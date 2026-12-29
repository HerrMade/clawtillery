// The rectangles belong to the last frame the player actually saw. Keep input in
// viewport fractions so Slate window offsets and OS DPI never enter the HUD layout.
#include "ClawGameMode.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "GenericPlatform/GenericApplication.h"
#include "Framework/Application/IInputProcessor.h"
#include "Framework/Application/SlateApplication.h"
#include "Widgets/SViewport.h"

void AClawHUD::BlockMenu(EClawLayer Layer)
{
    MenuLayer=Layer;
    MenuHits.Reset();
}

void AClawHUD::Button(const FKey& Key, float X, float Y, float W, float H)
{
    Hot(EClawTap::Key,X,Y,W,H);
    MenuHits.Last().Tap.Key=Key;
}

void AClawHUD::Hot(EClawTap Type, float X, float Y, float W, float H, int32 Index, int32 Step)
{
    FClawMenuTap Item;
    Item.Type=Type;
    Item.Index=Index;
    Item.Step=Step;
    MenuHits.Add(FClawMenuHit{Item,X,Y,W,H});
}

int32 AClawHUD::HitAt(FVector2D Fraction) const
{
    const double X=Fraction.X*ViewW,Y=Fraction.Y*ViewH;
    for (int32 i=MenuHits.Num()-1;i>=0;--i)
    {
        const auto& R=MenuHits[i];
        if (X>=R.X && X<R.X+R.W && Y>=R.Y && Y<R.Y+R.H) return i;
    }
    return INDEX_NONE;
}

void AClawHUD::FinishMenu()
{
    if (MenuHits.IsEmpty()) MenuLayer=EClawLayer::None;
    const int32 At=HitAt(MenuCursor);
    if (At==INDEX_NONE) return;
    const auto& R=MenuHits[At];
    Fill(FLinearColor(1.f,.85f,.55f,.11f),R.X,R.Y,R.W,R.H);
    Fill(FLinearColor(1.f,.66f,.15f,.95f),R.X+2.f,R.Y+R.H-3.f,R.W-4.f,3.f);
}

// Intercept pointer events before routing them to the viewport or the keyboard
// focus widget for editing names. Keyboard and IME keep their normal focus.
class FClawPointer final : public IInputProcessor
{
    TWeakObjectPtr<AClawController> Player;
    FKey Down;
    int32 DownAt=INDEX_NONE;
    FClawMenuTap DownItem;
    EClawLayer Layer=EClawLayer::None;
    TArray<FClawMenuTap> Queue;
    bool bSkipDouble=false;
    bool bArsenalClick=false;
    FKey SwallowUp;
    float WheelRest=0.f;

    AClawHUD* Screen() const { return Player.IsValid()?Cast<AClawHUD>(Player->GetHUD()):nullptr; }

    bool Position(FVector2D Absolute,FVector2D& Fraction) const
    {
        auto* World=Player.IsValid()?Player->GetWorld():nullptr;
        auto* View=World?World->GetGameViewport():nullptr;
        if (!View) return false;
        auto Widget=View->GetGameViewportWidget();
        if (!Widget.IsValid()) return false;
        const FGeometry& G=Widget->GetCachedGeometry();
        const FVector2D Size=G.GetLocalSize();
        if (Size.X<=0. || Size.Y<=0.) return false;
        Fraction=FVector2D(G.AbsoluteToLocal(Absolute))/Size;
        return Fraction.X>=0. && Fraction.Y>=0. && Fraction.X<1. && Fraction.Y<1.;
    }

    void Clear()
    {
        Queue.Reset();
        WheelRest=0.f;
        Down=FKey();
        DownAt=INDEX_NONE;
    }

    void SyncLayer(EClawLayer Next)
    {
        if (Layer==Next) return;
        // A second click must never act on a screen that appeared after the first,
        // including a dialog that interrupts gameplay.
        bSkipDouble=true;
        Clear();
        Layer=Next;
    }

    void Push(const FClawMenuTap& Item)
    {
        if (Queue.Num()<16) Queue.Add(Item);
    }

    void Key(const FKey& K)
    {
        FClawMenuTap Item;
        Item.Type=EClawTap::Key;
        Item.Key=K;
        Push(Item);
    }

    // Only a press that began on a stop of the sensitivity track holds its handle.
    // The minus and plus buttons share the tap type, but carry a step.
    bool Sliding() const
    {
        return Layer==EClawLayer::Mouse && Down==EKeys::LeftMouseButton && DownAt!=INDEX_NONE
            && DownItem.Type==EClawTap::Mouse && DownItem.Step==0;
    }

    // A held handle follows the horizontal place alone. Past an end of the track the last stop holds.
    static const FClawMenuTap* StopAt(const AClawHUD& H, double Across)
    {
        const double X=Across*H.ViewW;
        double Least=TNumericLimits<double>::Max();
        const FClawMenuTap* Stop=nullptr;
        for (const FClawMenuHit& R:H.MenuHits)
        {
            if (R.Tap.Type!=EClawTap::Mouse || R.Tap.Step!=0) continue;
            const double Off=FMath::Max3<double>(R.X-X,X-(R.X+R.W),0.);
            // On a shared edge the later stop wins, as in HitAt().
            if (Off<=Least) { Least=Off;Stop=&R.Tap; }
        }
        return Stop;
    }

    bool Dispatch(FVector2D Fraction, const FKey& K, bool bUp, int32 Wheel, bool bDouble)
    {
        auto* H=Screen();
        if (!H) return false;
        const bool bPhoto=Player->bPortrait;
        SyncLayer(bPhoto?EClawLayer::Portrait:H->MenuLayer);
        if (bUp && K==SwallowUp) { SwallowUp=FKey();return true; }
        if (!bUp && !Wheel)
        {
            if (K==SwallowUp) SwallowUp=FKey();
            // The arsenal has no layer, it keeps the captured mouse of the match. Its click closes it in
            // the simulation, so the second half of a double click would already pull the trigger.
            // Remember where the first half went: a slow or remote frame shows the closing too late.
            if (bDouble && (bSkipDouble || bArsenalClick)) { SwallowUp=K;return true; }
            bSkipDouble=false;
            bArsenalClick=K==EKeys::LeftMouseButton && Layer==EClawLayer::None && H->bArsenal;
        }
        if (Layer==EClawLayer::None) return false;
        const int32 At=bPhoto?INDEX_NONE:H->HitAt(Fraction);
        if (Wheel)
        {
            // Precision wheels send fractions of a notch. Act on whole notches only
            // and keep half of the queue free so scrolling never drops a click.
            if (FMath::Abs(WheelRest)<.99f) return true;
            // 12 x 1/12 can sum to just under 1. Do not spend that notch again.
            WheelRest=FMath::Fmod(WheelRest,1.f);
            if (FMath::Abs(WheelRest)>=.99f) WheelRest=0.f;
            if (Queue.Num()>=8) return true;
            if (bPhoto) { Key(Wheel>0?EKeys::Left:EKeys::Right);return true; }
            if (At!=INDEX_NONE)
            {
                auto Item=H->MenuHits[At].Tap;
                switch(Item.Type)
                {
                case EClawTap::SetupRow: case EClawTap::Detail: case EClawTap::Team:
                case EClawTap::Cat: case EClawTap::Paint: case EClawTap::StoryPage: case EClawTap::Chapter:
                    Item.Wheel=Wheel;
                    Push(Item);
                    return true;
                default: break;
                }
            }
            Key(Wheel>0?EKeys::MouseScrollUp:EKeys::MouseScrollDown);
            return true;
        }
        if (!bUp)
        {
            Down=K;
            DownAt=At;
            if (At!=INDEX_NONE) DownItem=H->MenuHits[At].Tap;
        }
        else if (Down!=K) return false; // Release a button first pressed in gameplay.
        else
        {
            const bool bSlide=Sliding();
            Down=FKey();
            if (K==EKeys::MiddleMouseButton && Layer==EClawLayer::Pause) Key(EKeys::Escape);
            else if (K==EKeys::RightMouseButton) Key(bPhoto?EKeys::F4:EKeys::Escape);
            else if (K==EKeys::LeftMouseButton && bPhoto) Key(EKeys::Right);
            else if (bSlide)
            {
                // Poll() sees the held handle once per frame, so the way since then, or a whole
                // drag between two frames, only exists here. Whatever lies below is not clicked.
                if (const FClawMenuTap* Stop=StopAt(*H,Fraction.X)) Push(*Stop);
            }
            else if (K==EKeys::LeftMouseButton && At!=INDEX_NONE && At==DownAt)
            {
                const auto& Item=H->MenuHits[At].Tap;
                if (Item.Key==DownItem.Key && Item.Type==DownItem.Type && Item.Index==DownItem.Index && Item.Step==DownItem.Step)
                    Push(Item);
            }
        }
        return true;
    }

    bool Route(FSlateApplication& App,const FPointerEvent& E,bool bUp,bool bDouble,int32 Wheel=0)
    {
        FVector2D P;
        if (!App.IsActive() || !Position(E.GetScreenSpacePosition(),P))
        {
            // This half of the click bypasses the menu, so forget its other half.
            const FKey K=E.GetEffectingButton();
            if (Down==K) Down=FKey();
            if (SwallowUp==K) SwallowUp=FKey();
            return false;
        }
        return Dispatch(P,E.GetEffectingButton(),bUp,Wheel,bDouble);
    }

public:
    explicit FClawPointer(AClawController* InPlayer) : Player(InPlayer) {}
    virtual const TCHAR* GetDebugName() const override { return TEXT("ClawMenu"); }
    virtual void Tick(const float,FSlateApplication&,TSharedRef<ICursor>) override {}
    virtual bool HandleMouseButtonDownEvent(FSlateApplication& App,const FPointerEvent& E) override { return Route(App,E,false,false); }
    virtual bool HandleMouseButtonDoubleClickEvent(FSlateApplication& App,const FPointerEvent& E) override { return Route(App,E,false,true); }
    virtual bool HandleMouseButtonUpEvent(FSlateApplication& App,const FPointerEvent& E) override
    {
        if (!Route(App,E,true,false)) return false;
        // Slate captures the native window before it calls preprocessors. Its
        // normal release is bypassed when one of them consumes the button up.
        if (App.GetPressedMouseButtons().IsEmpty())
        {
            if (auto Platform=App.GetPlatformApplication()) Platform->SetCapture(nullptr);
        }
        return true;
    }
    virtual bool HandleMouseWheelOrGestureEvent(FSlateApplication& App,const FPointerEvent& E,const FPointerEvent*) override
    {
        const float Delta=E.GetWheelDelta();
        if (Delta==0.f) return false;
        if (WheelRest*Delta<0.f) WheelRest=0.f;
        WheelRest+=Delta;
        return Route(App,E,false,false,Delta>0?1:-1);
    }

    FClawMenuTap Poll(AClawController& PC)
    {
        auto* H=Screen();
        if (!H || !FSlateApplication::IsInitialized()) return {};
        auto& App=FSlateApplication::Get();
        SyncLayer(PC.bPortrait?EClawLayer::Portrait:H->MenuLayer);
        const bool bMenu=Layer!=EClawLayer::None;
        if (App.IsActive() && bMenu!=PC.bShowMouseCursor)
        {
            PC.bShowMouseCursor=bMenu;
            if (bMenu)
            {
                PC.SetInputMode(FInputModeGameAndUI().SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock).SetHideCursorDuringCapture(false));
            }
            else PC.SetInputMode(FInputModeGameOnly());
        }
        if (!App.IsActive()) { Clear();SwallowUp=FKey(); }
        if (!bMenu || !App.IsActive() || !Position(App.GetCursorPos(),H->MenuCursor)) H->MenuCursor=FVector2D(-1.,-1.);
        PC.CurrentMouseCursor=bMenu && !PC.bPortrait && H->HitAt(H->MenuCursor)!=INDEX_NONE?EMouseCursor::Hand:EMouseCursor::Default;
        if (Queue.IsEmpty())
        {
            // The slider of the sensitivity panel follows the held button, Dispatch() adds the place of the release.
            if (!Sliding() || H->MenuCursor.X<0.) return {};
            if (const FClawMenuTap* Stop=StopAt(*H,H->MenuCursor.X)) return *Stop;
            return {};
        }
        auto Item=Queue[0];
        Queue.RemoveAt(0,1,EAllowShrinking::No);
        return Item;
    }

#if WITH_DEV_AUTOMATION_TESTS
    // Sends events through the real Dispatch() over the hit areas DrawMouse() leaves at 1920 x 1080.
    // Needs neither a window nor a world.
    static bool SliderTest(FString& Problem)
    {
        auto* PC=NewObject<AClawController>();
        auto* Hud=NewObject<AClawHUD>();
        PC->MyHUD=Hud;
        Hud->ViewW=1920.f;
        Hud->ViewH=1080.f;
        Hud->MenuLayer=EClawLayer::Mouse;
        constexpr float Left=468.f,StopW=984.f/59.f,TrackY=545.f,ButtonY=451.f,PlateY=769.f;
        FClawMenuTap Item;
        Item.Type=EClawTap::Mouse;
        for (int32 Side=-1;Side<=1;Side+=2)
        {
            Item.Step=Side;
            Hud->MenuHits.Add(FClawMenuHit{Item,Side<0?Left:1320.f,401.f,132.f,100.f});
        }
        Item.Step=0;
        for (int32 i=0;i<59;++i)
        {
            Item.Index=2+i;
            Hud->MenuHits.Add(FClawMenuHit{Item,Left+StopW*i,515.f,StopW,60.f});
        }
        FClawMenuTap Done;
        Done.Type=EClawTap::Key;
        Done.Key=EKeys::Enter;
        Hud->MenuHits.Add(FClawMenuHit{Done,Left,739.f,260.f,60.f});

        FClawPointer Mouse(PC);
        const auto Notch=[&](int32 Tenth) { return Left+StopW*(Tenth-2+.5f); };
        const auto Send=[&](const FKey& Which,bool bUp,float X,float Y,int32 Wheel=0)
        {
            return Mouse.Dispatch(FVector2D(X/1920.,Y/1080.),Which,bUp,Wheel,false);
        };
        const auto Drag=[&](float FromX,float FromY,float ToX,float ToY)
        {
            Send(EKeys::LeftMouseButton,false,FromX,FromY);
            Send(EKeys::LeftMouseButton,true,ToX,ToY);
        };
        // Compares and empties what waits for the next frames.
        const auto Expect=[&](const TCHAR* Case,const TCHAR* Wanted)
        {
            FString Got;
            for (const FClawMenuTap& Next:Mouse.Queue)
            {
                if (Next.Type==EClawTap::Key) Got+=Next.Key.ToString();
                else if (Next.Step!=0) Got+=FString::Printf(TEXT("step%d"),Next.Step);
                else Got+=FString::Printf(TEXT("%d"),Next.Index);
                Got+=TEXT(" ");
            }
            Mouse.Queue.Reset();
            if (Problem.IsEmpty() && Got!=Wanted) Problem=FString::Printf(TEXT("%s: got '%s', wanted '%s'"),Case,*Got,Wanted);
        };

        Drag(Notch(10),TrackY,Notch(10),TrackY);
        Expect(TEXT("Click on a stop"),TEXT("10 "));
        Drag(Notch(10),TrackY,Notch(20),TrackY);
        Expect(TEXT("Whole drag between two frames"),TEXT("20 "));

        Send(EKeys::LeftMouseButton,false,Notch(10),TrackY);
        const FClawMenuTap* Held=Mouse.Sliding()?StopAt(*Hud,Notch(15)/1920.):nullptr;
        if (Problem.IsEmpty() && (!Held || Held->Index!=15)) Problem=TEXT("The held handle does not follow");
        Send(EKeys::LeftMouseButton,true,Notch(24),TrackY+60.f);
        Expect(TEXT("Way after the last frame, below the track"),TEXT("24 "));

        Drag(Notch(10),TrackY,Notch(5),PlateY);
        Expect(TEXT("Release over another button"),TEXT("5 "));
        Drag(Notch(10),TrackY,1900.f,TrackY);
        Drag(Notch(10),TrackY,10.f,TrackY);
        Expect(TEXT("Past both ends"),TEXT("60 2 "));
        for (int32 At=2;At<=60;++At)
        {
            Drag(Notch(10),TrackY,Notch(At),TrackY);
            Expect(TEXT("Drag to each sensitivity"),*FString::Printf(TEXT("%d "),At));
        }

        // Directly after a drag: its remembered stop must not turn this press into another one.
        Drag(Left+60.f,700.f,Notch(20),TrackY);
        Expect(TEXT("Press on empty ground"),TEXT(""));
        Drag(Left+60.f,ButtonY,Left+60.f,ButtonY);
        Expect(TEXT("Click on minus"),TEXT("step-1 "));
        Drag(Left+60.f,ButtonY,Notch(20),TrackY);
        Drag(Left+60.f,PlateY,Notch(20),TrackY);
        Expect(TEXT("Press on a button"),TEXT(""));

        Send(EKeys::LeftMouseButton,false,Notch(10),TrackY);
        Mouse.WheelRest=1.f;
        Send(FKey(),false,Notch(10),TrackY,1);
        Send(EKeys::LeftMouseButton,true,Notch(20),TrackY);
        Expect(TEXT("Wheel before the release"),TEXT("MouseScrollUp 20 "));

        // The panel closes under the held button. Its release belongs to nobody, also after reopening.
        Send(EKeys::LeftMouseButton,false,Notch(10),TrackY);
        Hud->MenuLayer=EClawLayer::None;
        const bool bTaken=Send(EKeys::LeftMouseButton,true,Notch(20),TrackY);
        if (Problem.IsEmpty() && (bTaken || Mouse.Sliding())) Problem=TEXT("The drag outlives its panel");
        Hud->MenuLayer=EClawLayer::Mouse;
        Send(EKeys::LeftMouseButton,true,Notch(20),TrackY);
        Expect(TEXT("Release after closing"),TEXT(""));
        return Problem.IsEmpty();
    }
#endif
};

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawSliderDragTest,"Clawtillery.Input.SliderDrag",
    EAutomationTestFlags::EditorContext|EAutomationTestFlags::ClientContext|EAutomationTestFlags::ProductFilter)

bool FClawSliderDragTest::RunTest(const FString& Parameters)
{
    FString Problem;
    if (!FClawPointer::SliderTest(Problem)) AddError(Problem);
    return Problem.IsEmpty();
}
#endif

void AClawController::OpenPointer()
{
    if (!FSlateApplication::IsInitialized() || Pointer.IsValid()) return;
    Pointer=MakeShared<FClawPointer>(this);
    FSlateApplication::Get().RegisterInputPreProcessor(Pointer);
}

void AClawController::ClosePointer()
{
    if (Pointer.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Pointer);
    Pointer.Reset();
}

void AClawController::TickPointer()
{
    Tap=Pointer.IsValid()?Pointer->Poll(*this):FClawMenuTap();
}

bool AClawController::Pressed(const FKey& Key) const
{
    // This tick belongs to the sensitivity panel, see TickMouse().
    if (bMouseKeys) return false;
    return (Tap.Type==EClawTap::Key && Tap.Key==Key) || WasInputKeyJustPressed(Key);
}
