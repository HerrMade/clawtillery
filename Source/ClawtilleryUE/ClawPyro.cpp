// Weapon effects: rolling fireballs, shock fronts, burning arcs and projectile
// ribbons. Everything is rebuilt from the frame that the host sent. There is no
// clock and no random state here, so a paused or repeated frame looks the same
// and nothing can feed back into the simulation.
#include "ClawStage.h"
#include "Camera/CameraActor.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/PointLightComponent.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/AutomationTest.h"
#include "Misc/Base64.h"
#include "ProceduralMeshComponent.h"

namespace ClawPyro
{
    // Little-endian floats from Scene.combustion in runtime/Scene.cjs. Lengths are
    // simulation units with Y up. One simulation unit is two Unreal units.
    struct FBurst { float At[3],Reach,Hue[3],Age,Dust[3],Life,Wind[2],Lead[2],Seed,Floor,Ground; };
    // A negative width marks the head of the next ribbon.
    struct FKnot { float At[3],Width,Hue[3],Fade,Smoke; };
    struct FFleck { float At[3],Size,Hue[3],Alpha,Speed[3]; };
    // One round dot of the "particles" stream, which DrawSparks shows after DrawPyro.
    struct FMote { float At[3],Size,Hue[3],Alpha; };
    static_assert(sizeof(FBurst)==76 && sizeof(FKnot)==36 && sizeof(FFleck)==44 && sizeof(FMote)==32,"Pyro protocol mismatch");

    constexpr double Tau=2.0*UE_DOUBLE_PI;
    constexpr int32 MaxPuffs=176;
    constexpr int32 MaxWisps=48;
    // Upper bounds for the fronts, ribbons and sparks of one frame. Fireballs go in first and
    // flecks last, so a crowded frame only loses its smallest pieces.
    constexpr int32 LowQuads=512;
    constexpr int32 HighQuads=4096;
    constexpr int32 MaxTouches=6;
    // Places that settled smoke has to leave readable, and sight lines through dust dots.
    constexpr int32 MaxMarks=20;
    constexpr int32 MaxLines=64;
    // Most of the view that all settled layers together may cover, in front of a cat that was
    // just hit and in front of the ground around a crater.
    constexpr double CatVeil=.26;
    constexpr double SceneVeil=.45;
    // Seconds that a hit cat keeps its clear view. Longer than any burst lives.
    constexpr double HurtSpan=2.6;

    struct FMark
    {
        FVector At;
        double Most=SceneVeil;
    };
    struct FLens
    {
        FVector Eye,Ahead,Right,Up;
        bool bLow=false;
        bool bCalm=false;
        // Tangent of half the vertical view angle. Zero while it is unknown, and then nothing
        // adapts to the size of the picture.
        double Slope=0.0;
        // Cats that should stay readable behind smoke, see Watch.
        TArray<FVector,TInlineAllocator<16>> Figures;
        // Hit cats and crater rims, see Watch and Rims.
        TArray<FMark,TInlineAllocator<20>> Marks;
    };
    struct FPuff
    {
        FVector At;
        double Half=0.0,Depth=0.0;
        // How far this puff thins out in front of a cat, from 0 to 1.
        double Part=0.0;
        // Zero during the flash, one once the smoke has to respect the marks. See Calming.
        double Settled=0.0;
        FColor Colour;
        FVector2D Tone,Flow,Drift;
    };
    struct FNode
    {
        FVector At,Side;
        double Half=0.0;
        FColor Colour;
        FVector2D Tone;
    };
    // Four vertices per quad. Flow and Drift are only filled for M_Pyro.
    struct FBatch
    {
        TArray<FVector> Points;
        TArray<FColor> Colours;
        TArray<FVector2D> Face,Tone,Flow,Drift;
        // Most vertices this batch accepts, a multiple of four. Zero leaves it open.
        int32 Limit=0;
        void Add(const FVector& Point,const FColor& Colour,const FVector2D& InFace,const FVector2D& InTone)
        {
            if (Limit>0 && Points.Num()>=Limit) return;
            Points.Add(Point);
            Colours.Add(Colour);
            Face.Add(InFace);
            Tone.Add(InTone);
        }
    };

    template<typename T>
    static bool Unpack(const FJsonObject& Frame,const TCHAR* Field,TArray<T>& Out)
    {
        Out.Reset();
        FString Text;
        if (!Frame.TryGetStringField(Field,Text) || Text.IsEmpty()) return true;
        constexpr int32 Stride=static_cast<int32>(sizeof(T));
        TArray<uint8> Bytes;
        if (!FBase64::Decode(Text,Bytes) || Bytes.Num()%Stride!=0) return false;
        Out.SetNumUninitialized(Bytes.Num()/Stride);
        FMemory::Memcpy(Out.GetData(),Bytes.GetData(),Bytes.Num());
        return true;
    }
    static FVector Place(const float* V)
    {
        return FVector(2.0*V[0],2.0*V[2],2.0*V[1]);
    }
    static double Number(const FJsonObject& Object,const TCHAR* Field,double Missing=0.0)
    {
        double Value=Missing;
        return Object.TryGetNumberField(Field,Value) && FMath::IsFinite(Value) ? Value : Missing;
    }
    static FVector Triple(const FJsonObject& Object,const TCHAR* X,const TCHAR* Y,const TCHAR* Z)
    {
        return FVector(2.0*Number(Object,X),2.0*Number(Object,Z),2.0*Number(Object,Y));
    }
    static double Smooth(double From,double To,double X)
    {
        const double T=FMath::Clamp((X-From)/FMath::Max(To-From,1.e-6),0.0,1.0);
        return T*T*(3.0-2.0*T);
    }
    // A fixed hash in place of a random stream keeps every puff on its own path.
    static double Dice(double Seed,int32 Index,int32 Lane)
    {
        return FMath::Frac(FMath::Sin(Seed*91.7+Index*12.9898+Lane*78.233)*43758.5453);
    }
    static double ShellSpan(double Reach)
    {
        return .26+.0008*Reach;
    }
    static double Surge(double Time,double Rate,double Lag)
    {
        return 1.0-FMath::Exp(-Rate*Time)-.22*Smooth(.3+.16*Lag,.9+.2*Lag,Time);
    }
    static FColor Tinted(const float* Hue,double White,double Alpha)
    {
        const float W=static_cast<float>(FMath::Clamp(White,0.0,1.0));
        const float A=static_cast<float>(FMath::Clamp(Alpha,0.0,1.0));
        return FLinearColor(FMath::Lerp(Hue[0],1.f,W),FMath::Lerp(Hue[1],1.f,W),FMath::Lerp(Hue[2],1.f,W),A).ToFColor(false);
    }
    // Cooling darkens a colour and deepens its own hue, so orange falls to red coals and
    // blue to deep blue. A heat of one leaves the colour alone.
    static void Ember(const float* Hue,double Heat,float (&Out)[3])
    {
        const float Peak=FMath::Max(.001f,FMath::Max3(Hue[0],Hue[1],Hue[2]));
        const float Warm=static_cast<float>(FMath::Clamp(Heat,0.0,1.0));
        for (int32 Channel=0;Channel<3;++Channel)
        {
            Out[Channel]=Hue[Channel]*FMath::Lerp(.55f*Hue[Channel]/Peak,1.f,Warm);
        }
    }
    // Thin lines in amber or lime read as the outline of the yellow team. Those turn to raw
    // wool, every other load keeps its colour.
    static void Woolly(const float* Hue,float (&Out)[3])
    {
        constexpr float Wool[3]={1.f,.8f,.68f};
        const float Peak=FMath::Max(.001f,FMath::Max3(Hue[0],Hue[1],Hue[2]));
        const double Yellow=Smooth(.3,.6,Hue[0]/Peak)*Smooth(.3,.55,Hue[1]/Peak)*(1.0-Smooth(.4,.8,Hue[2]/Peak));
        for (int32 Channel=0;Channel<3;++Channel)
        {
            Out[Channel]=FMath::Lerp(Hue[Channel],Peak*Wool[Channel],static_cast<float>(.85*Yellow));
        }
    }
    // From the weapon colour at zero to the dust of the place at one.
    static void Ashen(const FBurst& Burst,double Share,float (&Out)[3])
    {
        const float Ash=static_cast<float>(FMath::Clamp(Share,0.0,1.0));
        for (int32 Channel=0;Channel<3;++Channel)
        {
            Out[Channel]=FMath::Lerp(Burst.Hue[Channel],Burst.Dust[Channel],Ash);
        }
    }

    // A burst does not name its weapon, and the weapon of the turn is no help because the next
    // turn can start while the smoke still rolls. Size and colour never change during a burst,
    // so its character is read from those two.
    static bool IsPellet(const FBurst& Burst)
    {
        return Burst.Reach<19.f;
    }
    // One for powder and flame, zero for ice, milk, mint and every other cold load.
    static double FireShare(const FBurst& Burst)
    {
        const double Peak=FMath::Max(.001f,FMath::Max3(Burst.Hue[0],Burst.Hue[1],Burst.Hue[2]));
        const double Amber=(Burst.Hue[0]-Burst.Hue[2])/Peak;
        const double Verdant=(Burst.Hue[1]-Burst.Hue[0])/Peak;
        return Smooth(.06,.4,Amber)*(1.0-Smooth(0.0,.25,Verdant));
    }
    // Zero up to an ordinary grenade, one for the bell and the milk churn.
    static double WeightShare(const FBurst& Burst)
    {
        return Smooth(58.0,110.0,Burst.Reach);
    }
    // Ground carries one bit per rim sample that found terrain, at 0, 90, 180 and 270
    // degrees. 16 stands for open water and 0 for a burst in the air.
    static bool OnWater(const FBurst& Burst)
    {
        return Burst.Ground>15.5f;
    }
    static bool Holds(const FBurst& Burst,double Angle)
    {
        const int32 Code=static_cast<int32>(FMath::Clamp(Burst.Ground,0.f,16.f)+.5f);
        const int32 Side=static_cast<int32>(4.0*FMath::Frac(Angle/Tau)+.5)&3;
        return OnWater(Burst) || ((Code>>Side)&1)!=0;
    }
    // Pellets, water and cold loads lose their glow early.
    static double Quench(const FBurst& Burst)
    {
        return (IsPellet(Burst) ? .45 : 1.0)*(OnWater(Burst) ? .6 : 1.0)*(.65+.35*FireShare(Burst));
    }
    static FLinearColor Light(const FJsonObject& Frame,const TCHAR* Field,float Low,float High)
    {
        const TArray<TSharedPtr<FJsonValue>>& Values=Frame.GetArrayField(Field);
        if (Values.Num()!=3) return FLinearColor(Low,Low,Low);
        FLinearColor Raw=FLinearColor::Black;
        Raw.R=static_cast<float>(Values[0]->AsNumber());
        Raw.G=static_cast<float>(Values[1]->AsNumber());
        Raw.B=static_cast<float>(Values[2]->AsNumber());
        const float Peak=FMath::Max3(Raw.R,Raw.G,Raw.B);
        return Peak>.001f ? Raw*(FMath::Clamp(Peak,Low,High)/Peak) : FLinearColor(Low,Low,Low);
    }

    // M_Spark fades towards the rim of its unit square. Pinning V to the middle turns
    // that round dot into a band with soft edges.
    static void Strip(FBatch& Batch,const TArray<FNode>& Nodes)
    {
        for (int32 I=1;I<Nodes.Num();++I)
        {
            const FNode& A=Nodes[I-1];
            const FNode& B=Nodes[I];
            Batch.Add(A.At-A.Side,A.Colour,FVector2D(0.0,.5),A.Tone);
            Batch.Add(A.At+A.Side,A.Colour,FVector2D(1.0,.5),A.Tone);
            Batch.Add(B.At+B.Side,B.Colour,FVector2D(1.0,.5),B.Tone);
            Batch.Add(B.At-B.Side,B.Colour,FVector2D(0.0,.5),B.Tone);
        }
    }
    static void Ribbon(FBatch& Batch,TArray<FNode>& Nodes,const FVector& Eye)
    {
        const int32 Last=Nodes.Num()-1;
        if (Last<1) return;
        for (int32 I=0;I<=Last;++I)
        {
            const FVector Run=Nodes[FMath::Min(I+1,Last)].At-Nodes[FMath::Max(I-1,0)].At;
            Nodes[I].Side=FVector::CrossProduct(Run,Nodes[I].At-Eye).GetSafeNormal()*Nodes[I].Half;
        }
        Strip(Batch,Nodes);
    }

    // Living cats in plain view of the camera. Covered and boxed ones stay out of the list, so
    // thinner smoke never gives a hiding place away.
    static void Watch(const FJsonObject& Frame,FLens& Lens)
    {
        const TArray<TSharedPtr<FJsonValue>>* Cats=nullptr;
        if (!Frame.TryGetArrayField(TEXT("cats"),Cats) || !Cats) return;
        for (const TSharedPtr<FJsonValue>& Value:*Cats)
        {
            const TSharedPtr<FJsonObject>* Cat=nullptr;
            if (!Value.IsValid() || !Value->TryGetObject(Cat) || !Cat || !Cat->IsValid()) continue;
            bool bAlive=false;
            bool bCovered=true;
            bool bBoxed=false;
            (*Cat)->TryGetBoolField(TEXT("alive"),bAlive);
            (*Cat)->TryGetBoolField(TEXT("covered"),bCovered);
            (*Cat)->TryGetBoolField(TEXT("box"),bBoxed);
            if (!bAlive || bCovered || bBoxed) continue;
            const FVector Body=Triple(**Cat,TEXT("x"),TEXT("y"),TEXT("z"));
            Lens.Figures.Add(Body);
            // The middle of a cat lies six simulation units above its position.
            if (Number(**Cat,TEXT("hurtT"),99.0)<HurtSpan && Lens.Marks.Num()<MaxMarks)
            {
                Lens.Marks.Add(FMark{Body+FVector(0.0,0.0,12.0),CatVeil});
            }
        }
    }
    // The ground that the host found around each crater, newest blast first. This is where a cat
    // can land or hold on. It depends on the blast alone, so it says nothing about hidden cats.
    static void Rims(const TArray<FBurst>& Bursts,FLens& Lens)
    {
        for (int32 I=Bursts.Num()-1;I>=0;--I)
        {
            const FBurst& Burst=Bursts[I];
            if (OnWater(Burst)) continue;
            const double Wide=2.2*Burst.Reach;
            for (int32 Side=0;Side<4;++Side)
            {
                const double Angle=.25*Tau*Side;
                if (!Holds(Burst,Angle)) continue;
                if (Lens.Marks.Num()>=MaxMarks) return;
                Lens.Marks.Add(FMark{FVector(2.0*Burst.At[0]+Wide*FMath::Cos(Angle),2.0*Burst.At[2]+Wide*FMath::Sin(Angle),
                    2.0*Burst.Floor+2.0),SceneVeil});
            }
        }
    }

    // The flash may hide everything. After that the smoke gives way, and it is done with that
    // before 0.6 seconds, so edge and cat can be read from there on.
    static double Calming(double Age)
    {
        // In the tavern a barrel can detonate 16 ticks after the rocket.
        // Leave the two flashes intact. Clear the follow-up cloud in time
        // to see the landing 36 ticks after the first shot.
        return Smooth(.205,.35,Age);
    }
    // The first 0.22 seconds belong to light, yarn and the true radius. Cold smoke only shows
    // its wisps until then and closes up afterwards. Fire does not wait.
    static double Curtain(double Age)
    {
        return Smooth(.2,.36,Age);
    }
    // How far a round layer stands in front of a point, from 0 to 1. Compares both where the
    // sight line crosses the layer. Softness is the depth over which a layer moves in front.
    static double Masking(const FLens& Lens,const FVector& At,double Half,double Softness,const FVector& Point)
    {
        const FVector Offset=At-Lens.Eye;
        const FVector Sight=Point-Lens.Eye;
        const double Near=FVector::DotProduct(Offset,Lens.Ahead);
        const double Range=FVector::DotProduct(Sight,Lens.Ahead);
        if (Range<=1.0 || Range<=Near) return 0.0;
        const double Beside=(Offset-Sight*(Near/Range)).Size();
        return Smooth(0.0,Softness,Range-Near)*(1.0-Smooth(Half*.45,Half*1.2,Beside));
    }
    // The same for smoke in front of a mark. Dust that hugs the mark counts almost at once.
    static double Overlay(const FLens& Lens,const FVector& At,double Half,const FVector& Point)
    {
        return Masking(Lens,At,Half,.3*Half+4.0,Point);
    }
    // What is left of a small solid piece in front of a mark. It never vanishes, so splinters
    // still fly across the picture.
    static double Spared(const FLens& Lens,const FVector& At,double Size,double Settled)
    {
        if (Settled<=0.0) return 1.0;
        double Cover=0.0;
        for (const FMark& Mark:Lens.Marks) Cover=FMath::Max(Cover,Masking(Lens,At,Size+24.0,Size+10.0,Mark.At));
        return 1.0-.7*Settled*Cover;
    }
    // What is left of a thin line or spark in front of any cat in plain view, at every age.
    static double Sidestep(const FLens& Lens,const FVector& At,double Size)
    {
        double Cover=0.0;
        for (const FVector& Figure:Lens.Figures)
        {
            Cover=FMath::Max(Cover,Masking(Lens,At,Size+22.0,Size+10.0,Figure+FVector(0.0,0.0,12.0)));
        }
        return 1.0-.8*Cover;
    }
    // Height of the picture in world units at the depth of a point. Strokes take their least
    // width from it, so they survive a long shot.
    static double Tall(const FLens& Lens,const FVector& At)
    {
        return 2.0*Lens.Slope*FMath::Max(0.0,FVector::DotProduct(At-Lens.Eye,Lens.Ahead));
    }

    // Thin out smoke that drifts into the lens, anything on the sight line while the player
    // is aiming, and lingering smoke between the lens and a cat.
    static void Release(const FLens& Lens,TArray<FPuff>& Puffs,FPuff Puff,const float* Hue,double Alpha)
    {
        if (Puffs.Num()>=MaxPuffs) return;
        const FVector Offset=Puff.At-Lens.Eye;
        Puff.Depth=FVector::DotProduct(Offset,Lens.Ahead);
        double Seen=Alpha*Smooth(Puff.Half*.5,Puff.Half*1.5+14.0,Puff.Depth);
        if (Lens.bCalm)
        {
            const double Aside=(Offset-Lens.Ahead*Puff.Depth).Size();
            Seen*=1.0-.82*(1.0-Smooth(Puff.Half*.4,Puff.Half*1.5,Aside));
        }
        if (Seen<.012) return;
        if (Puff.Part>0.0)
        {
            double Cover=0.0;
            for (const FVector& Figure:Lens.Figures) Cover=FMath::Max(Cover,Masking(Lens,Puff.At,Puff.Half,Puff.Half+10.0,Figure));
            Seen*=1.0-Puff.Part*Cover;
            if (Seen<.012) return;
        }
        Puff.Colour=Tinted(Hue,0.0,Seen);
        Puffs.Add(Puff);
    }

    // One soft layer between the lens and the scene: a puff of this file or a dust dot of the core.
    struct FVeil
    {
        FVector At;
        double Half=0.0;
        // Optical depth in the middle. Depths of several layers simply add up.
        double Thick=0.0;
        double Settled=0.0;
        // Share of that depth that may stay.
        double Keep=1.0;
        bool bDust=false;
    };
    static double LayerDepth(double Alpha)
    {
        return -FMath::Loge(1.0-FMath::Clamp(Alpha,0.0,.98));
    }
    static double Thinned(double Alpha,double Keep)
    {
        return 1.0-FMath::Exp(-LayerDepth(Alpha)*Keep);
    }
    // All settled layers in front of one mark share a budget, however many blasts they come from.
    // Only layers on the sight line pay for it, so the plume above and beside keeps its shape.
    static void OpenSight(const FLens& Lens,TArray<FVeil>& Veils)
    {
        TArray<FMark,TInlineAllocator<32>> Marks;
        Marks.Append(Lens.Marks);
        // Dust dots outlive the bursts on Low, and the rims leave with the bursts. So every dot
        // also clears its own sight line, down to whatever lies behind it.
        int32 Lines=0;
        for (const FVeil& Veil:Veils)
        {
            if (!Veil.bDust || Veil.Settled<=0.0 || Lines>=MaxLines) continue;
            ++Lines;
            Marks.Add(FMark{Lens.Eye+(Veil.At-Lens.Eye)*1000.0,SceneVeil});
        }
        TArray<double,TInlineAllocator<256>> Shares;
        Shares.SetNumZeroed(Veils.Num());
        for (const FMark& Mark:Marks)
        {
            double Total=0.0;
            for (int32 I=0;I<Veils.Num();++I)
            {
                const FVeil& Veil=Veils[I];
                Shares[I]=Veil.Settled>0.0 ? Veil.Settled*Overlay(Lens,Veil.At,Veil.Half,Mark.At) : 0.0;
                Total+=Shares[I]*Veil.Thick;
            }
            const double Budget=LayerDepth(Mark.Most);
            if (Total<=Budget) continue;
            for (int32 I=0;I<Veils.Num();++I)
            {
                Veils[I].Keep=FMath::Min(Veils[I].Keep,1.0-Smooth(0.0,.5,Shares[I])*(1.0-Budget/Total));
            }
        }
    }

    // The core sends neither kind nor age of a dot. Its dust is large and nearly grey. Flames,
    // sparks, foam and signal smoke are more saturated.
    static bool IsDust(const FMote& Mote)
    {
        const float Peak=FMath::Max3(Mote.Hue[0],Mote.Hue[1],Mote.Hue[2]);
        const float Least=FMath::Min3(Mote.Hue[0],Mote.Hue[1],Mote.Hue[2]);
        return Mote.Size>5.f && Mote.Alpha<=.8f && Least>=.53f*Peak;
    }
    // Is this dot smoke that has to give way, from 0 to 1?
    static double DustShare(const FMote& Mote,const TArray<FBurst>& Bursts)
    {
        if (!IsDust(Mote)) return 0.0;
        bool bNear=false;
        double Newest=99.0;
        for (const FBurst& Burst:Bursts)
        {
            const double Gap=FVector::Dist(Place(Mote.At),Place(Burst.At));
            // The flash of the core rests exactly on the blast. Dust starts beside it.
            if (Gap<1.0) return 0.0;
            if (Gap>=2.0*(Burst.Reach+40.0)) continue;
            bNear=true;
            Newest=FMath::Min(Newest,static_cast<double>(Burst.Age));
        }
        // A dust dot starts at .76 and fades late. Below .7 it is older than any flash, and that
        // still holds when the burst has already left the frame. So nothing pops back.
        const double Old=1.0-Smooth(.7,.755,Mote.Alpha);
        return FMath::Max(Old,bNear ? Calming(Newest) : 0.0)*Smooth(5.0,9.0,Mote.Size);
    }
    // The same delay as Curtain for the dust dots of the core, which carry the smoke on Low.
    // Gives the share of each dot that may show, or nothing at all when no blast is that young.
    // It reads the opacity as sent, so ask before Unveil and apply the answer after it.
    static TArray<float> Await(const TArray<FMote>& Motes,const TArray<FBurst>& Bursts)
    {
        TArray<float> Shares;
        if (!Bursts.ContainsByPredicate([](const FBurst& Burst){return Curtain(Burst.Age)<1.0;})) return Shares;
        Shares.Init(1.f,Motes.Num());
        for (int32 I=0;I<Motes.Num();++I)
        {
            const FMote& Mote=Motes[I];
            if (!IsDust(Mote)) continue;
            double Newest=99.0;
            bool bFlash=false;
            for (const FBurst& Burst:Bursts)
            {
                const double Gap=FVector::Dist(Place(Mote.At),Place(Burst.At));
                // The flash of the core rests exactly on the blast, see DustShare.
                bFlash=bFlash || Gap<1.0;
                if (Gap<2.0*(Burst.Reach+40.0)) Newest=FMath::Min(Newest,static_cast<double>(Burst.Age));
            }
            if (bFlash) continue;
            // Dust of an earlier blast has already faded below its first opacity and stays.
            const double Fresh=Smooth(.7,.755,Mote.Alpha)*Smooth(5.0,9.0,Mote.Size);
            Shares[I]=static_cast<float>(1.0-.6*Fresh*(1.0-Curtain(Newest)));
        }
        return Shares;
    }
    // Clears the marks in puffs and dots together. Nothing is added, moved or recoloured. Returns
    // whether a dot has changed.
    static bool Unveil(const FLens& Lens,const TArray<FBurst>& Bursts,TArray<FPuff>& Puffs,TArray<FMote>& Motes)
    {
        const int32 Own=Puffs.Num();
        TArray<FVeil> Veils;
        TArray<int32> Origins;
        Veils.Reserve(Own+MaxLines);
        for (const FPuff& Puff:Puffs)
        {
            FVeil Veil;
            Veil.At=Puff.At;
            Veil.Half=Puff.Half;
            Veil.Thick=LayerDepth(Puff.Colour.A/255.0);
            Veil.Settled=Puff.Settled;
            Veils.Add(Veil);
        }
        for (int32 I=0;I<Motes.Num();++I)
        {
            const double Settled=DustShare(Motes[I],Bursts);
            if (Settled<=0.0) continue;
            FVeil Veil;
            Veil.At=Place(Motes[I].At);
            Veil.Half=2.0*Motes[I].Size;
            Veil.Thick=LayerDepth(Motes[I].Alpha);
            Veil.Settled=Settled;
            Veil.bDust=true;
            Veils.Add(Veil);
            Origins.Add(I);
        }
        OpenSight(Lens,Veils);
        for (int32 I=0;I<Own;++I)
        {
            if (Veils[I].Keep>=1.0) continue;
            Puffs[I].Colour.A=static_cast<uint8>(FMath::RoundToInt32(255.0*Thinned(Puffs[I].Colour.A/255.0,Veils[I].Keep)));
        }
        // The same limit below which Release drops a puff.
        Puffs.RemoveAll([](const FPuff& Puff){return Puff.Colour.A<3;});
        bool bChanged=false;
        for (int32 I=0;I<Origins.Num();++I)
        {
            const double Keep=Veils[Own+I].Keep;
            if (Keep>=1.0) continue;
            FMote& Mote=Motes[Origins[I]];
            Mote.Alpha=static_cast<float>(Thinned(Mote.Alpha,Keep));
            bChanged=true;
        }
        return bChanged;
    }

    // A fireball that cools into a mushroom. The crown rolls up through the middle and
    // down the outside, a stem follows it, and a low skirt of dust hugs the ground. Pellets only
    // knock out a small low cloud, water turns the fire to steam and cold loads leave pale vapour.
    static void Billow(const FBurst& Burst,const FLens& Lens,TArray<FPuff>& Puffs)
    {
        const bool bPellet=IsPellet(Burst);
        const bool bWet=OnWater(Burst);
        const double Fire=FireShare(Burst);
        const double Damp=Quench(Burst);
        const double Pale=(bWet ? .2 : 0.0)+.18*(1.0-Fire);
        const double Reach=2.0*Burst.Reach;
        const double Age=Burst.Age;
        const double Life=FMath::Max(.1,static_cast<double>(Burst.Life));
        const double Open=1.0-FMath::Exp(-7.0*Age);
        const double Rise=Reach*(.3*Open+.55*Age)*(bPellet ? .45 : 1.0);
        const double Major=Reach*(.14+.34*Open+.09*Age);
        const double Minor=Reach*(.08+.17*Open);
        const double Heavy=FMath::Clamp(Reach/90.0,.6,1.5);
        const FVector Centre=Place(Burst.At);
        const FVector Push=FVector(Burst.Lead[0],Burst.Lead[1],0.0)*(.22*Reach*Open);
        const FVector Base=Centre+Push+FVector(Burst.Wind[0],Burst.Wind[1],0.0)*(34.0*Age*Age);
        const int32 Count=bPellet ? 8 : FMath::Clamp(12+static_cast<int32>(Reach/14.0),14,22);
        const int32 Crown=Count*3/5;
        // The column winds slowly around its axis, so the smoke curls as it climbs.
        const double Twist=(Burst.Seed<.5f ? .55 : -.55)*(1.0-FMath::Exp(-1.3*Age));
        for (int32 I=0;I<Count;++I)
        {
            const double A=Dice(Burst.Seed,I,1);
            const double B=Dice(Burst.Seed,I,2);
            const double D=Dice(Burst.Seed,I,3);
            const bool bSkirt=I>=Crown && Burst.Ground>.5f && I%2==0;
            const double Turn=2.39996*I+Tau*Burst.Seed+(bSkirt ? 0.0 : Twist);
            const FVector Out(FMath::Cos(Turn),FMath::Sin(Turn),0.0);
            const double Cool=(.3+.4*D)*Heavy*Damp;
            double Heat=1.0-Smooth(.04*Heavy*Damp,Cool,Age);
            double Fill=bPellet ? .6 : .88;
            double Soot=.2+.14*A;
            // Least opacity of cold smoke behind the curtain. The knuckles keep more of theirs, so
            // the outline stays curly while the broad lobes hold back.
            double Wisp=.3;
            FPuff Puff;
            // The flash may hide everything. The smoke after it should not.
            Puff.Part=.81*Smooth(.14,.49,Age);
            Puff.Settled=Calming(Age);
            if (I<Crown)
            {
                const double Roll=Tau*D-4.4*(1.0-FMath::Exp(-1.2*Age));
                // Small knuckles ride outside the large lobes and break up the round outline.
                const bool bKnuckle=I%3==2;
                if (bKnuckle) Wisp=.62;
                const double Wrap=Minor*(bKnuckle ? 1.45 : 1.0);
                Puff.At=Base+Out*(Major+Wrap*FMath::Cos(Roll))+FVector(0.0,0.0,Rise+1.15*Wrap*FMath::Sin(Roll));
                Puff.Half=Reach*(bKnuckle ? .15+.07*A : .27+.13*A)*(.34+.66*Open)*(1.0+.24*Age);
                // The cap turns to smoke first while the belly keeps glowing.
                const double Belly=.5-.5*FMath::Sin(Roll);
                Heat=1.0-Smooth(.04*Heavy*Damp,Cool*(.65+.75*Belly),Age);
            }
            else if (bSkirt)
            {
                const FVector Foot(Centre.X,Centre.Y,2.0*Burst.Floor);
                Puff.At=Foot+Push+Out*(Reach*(.2+(.62+.34*A)*Surge(Age,7.0,D)))+FVector(0.0,0.0,Reach*(.1+.12*Age));
                Puff.Half=Reach*(.17+.1*B)*(.4+.6*Open);
                Heat=0.0;
                Fill=.58;
                Soot=.36+.12*A;
            }
            else
            {
                const double Step=(I-Crown+.5)/(Count-Crown);
                Puff.At=Base+Out*(Reach*.16*B)+FVector(0.0,0.0,.9*Rise*Step);
                Puff.Half=Reach*(.2+.1*A)*(.4+.6*Open);
                // Open the view of the impact once the flash is over.
                Fill*=1.0-.3*Smooth(.25,.9,Age);
                if (Burst.Ground<15.5f)
                {
                    const double Mark=Cool+.12+.4*A;
                    const double Lick=Smooth(Mark-.24,Mark,Age)*(1.0-Smooth(Mark,Mark+.42,Age));
                    const double Warm=FMath::Max(Heat,(Lens.bCalm ? .12 : .32)*Fire*Lick);
                    Fill*=(.62+.38*Heat)/(.62+.38*Warm);
                    Heat=Warm;
                }
            }
            // Dissolve through the noise first, the plain fade only finishes the job.
            const double Gone=Smooth(Life*(.3+.2*B),Life*(.78+.2*A),Age);
            // The same noise opens cold smoke at the start and lets it close once the hit is read.
            const double Held=(1.0-Curtain(Age))*(1.0-Heat);
            Puff.Tone=FVector2D((Soot+Pale)*(.55+.45*Smooth(.1,.9,Age)),Heat);
            // Texture coordinates may be stored as half floats, so keep them small.
            Puff.Flow=FVector2D(3.0*A-1.5,3.0*B-1.5-.45*Age);
            Puff.Drift=FVector2D(3.0*D-1.5+.8*Age,FMath::Max(.7*Gone,.4*Held));
            // Flame keeps the weapon colour, cooled smoke takes on the dust of the place.
            float Hue[3];
            Ashen(Burst,bSkirt ? 1.0 : (bWet || bPellet ? .9 : .55)*(1.0-Heat)*Smooth(.1,bWet ? .4 : .8,Age),Hue);
            Release(Lens,Puffs,Puff,Hue,Fill*(.62+.38*Heat)*(1.0-Gone*Gone)*(1.0-(1.0-Wisp)*Held));
        }
    }

    // Stands in for Billow without M_Pyro: eight feathered puffs cool from the weapon colour
    // to smoke around one soft glow. M_Spark composites, so dim colours cover what is behind
    // them and bright ones add light. The luma cap keeps overlaps from burning out.
    static void Haze(const FBurst& Burst,const FLens& Lens,TArray<FPuff>& Puffs)
    {
        // Large soft quads are what costs Low its frame time, so a pellet gets by with four.
        const int32 Count=IsPellet(Burst) ? 4 : 9;
        const double Damp=Quench(Burst);
        const double Age=Burst.Age;
        const double Life=FMath::Max(.1,static_cast<double>(Burst.Life));
        const double Open=1.0-FMath::Exp(-7.0*Age);
        const FVector Centre=Place(Burst.At);
        // Never larger than the blast itself. From afar Bound and Pin make it readable.
        const double Reach=2.0*Burst.Reach;
        const FVector Base=Centre+FVector(Burst.Lead[0],Burst.Lead[1],0.0)*(.22*Reach*Open)
            +FVector(Burst.Wind[0],Burst.Wind[1],0.0)*(34.0*Age*Age);
        const float Luma=.3f*Burst.Hue[0]+.55f*Burst.Hue[1]+.15f*Burst.Hue[2];
        const float Dim=.42f/FMath::Max(.42f,Luma);
        for (int32 I=0;I<Count;++I)
        {
            const bool bGlow=I==Count-1;
            const double A=Dice(Burst.Seed,I,15);
            const double B=Dice(Burst.Seed,I,16);
            const double Turn=2.39996*I+Tau*Burst.Seed;
            const FVector Out(FMath::Cos(Turn),FMath::Sin(Turn),0.0);
            const double Heat=bGlow ? 1.0 : 1.0-Smooth(.05*Damp,(.3+.25*A)*Damp,Age);
            const double Gone=bGlow ? Smooth(.03,.36,Age) : Smooth(Life*(.35+.2*B),Life,Age);
            const double Spread=bGlow ? 0.0 : (.1+.36*A)*Open;
            const double Lift=bGlow ? .15 : .1+(.2+.4*B)*Open+.35*Age;
            FPuff Puff;
            Puff.At=Base+Out*(Reach*Spread)+FVector(0.0,0.0,Reach*Lift);
            Puff.Half=Reach*(bGlow ? .55+.35*Open : (.34+.16*B)*(.4+.6*Open)*(1.0+.4*Age));
            Puff.Tone=FVector2D(1.0,0.0);
            Puff.Part=bGlow ? 0.0 : .74*Smooth(.14,.44,Age);
            // The glow is out after .36 seconds on its own.
            Puff.Settled=bGlow ? 0.0 : Calming(Age);
            Puff.Flow=FVector2D::ZeroVector;
            Puff.Drift=FVector2D::ZeroVector;
            float Hue[3];
            for (int32 Channel=0;Channel<3;++Channel)
            {
                Hue[Channel]=FMath::Lerp(.38f*Burst.Dust[Channel]+.1f*Burst.Hue[Channel],Dim*Burst.Hue[Channel],static_cast<float>(Heat));
            }
            // Fade well before a quad could fill the view. Release also clears the sight line.
            const double Clear=Smooth(Puff.Half,3.0*Puff.Half+40.0,FVector::DotProduct(Puff.At-Lens.Eye,Lens.Ahead));
            // These puffs have no noise to open, so cold ones wait at a third of their strength.
            const double Held=(1.0-Curtain(Age))*(1.0-Heat);
            Release(Lens,Puffs,Puff,Hue,(bGlow ? .5 : .62)*(Lens.bCalm ? .6 : 1.0)*Clear*(1.0-Gone)*(1.0-.66*Held));
        }
    }
    // Draws the haze of all blasts as plain quads, from back to front.
    static void Feather(TArray<FPuff>& Puffs,const FLens& Lens,FBatch& Batch)
    {
        Puffs.Sort([](const FPuff& Left,const FPuff& Right){return Left.Depth>Right.Depth;});
        for (const FPuff& Puff:Puffs)
        {
            const FVector X=Lens.Right*Puff.Half;
            const FVector Y=Lens.Up*Puff.Half;
            Batch.Add(Puff.At-X-Y,Puff.Colour,FVector2D(0.0,0.0),Puff.Tone);
            Batch.Add(Puff.At+X-Y,Puff.Colour,FVector2D(1.0,0.0),Puff.Tone);
            Batch.Add(Puff.At+X+Y,Puff.Colour,FVector2D(1.0,1.0),Puff.Tone);
            Batch.Add(Puff.At-X+Y,Puff.Colour,FVector2D(0.0,1.0),Puff.Tone);
        }
    }

    // Two brief fronts: a pressure shell facing the camera and a dusty wave along the
    // ground. Both lean and brighten in the direction the projectile was travelling. A heavy
    // charge adds a slow swell behind them, and pellets are too small to push any air. All of
    // them run out just inside the reach of the blast, whose edge is drawn by Bound.
    static void Shock(const FBurst& Burst,const FLens& Lens,FBatch& Batch)
    {
        if (IsPellet(Burst)) return;
        const double Reach=2.0*Burst.Reach;
        const double Age=Burst.Age;
        const FVector Centre=Place(Burst.At);
        const FVector Push(Burst.Lead[0],Burst.Lead[1],0.0);
        const double Even=.6*(1.0-FMath::Min(1.0,Push.Size()));
        const double Depth=FVector::DotProduct(Centre-Lens.Eye,Lens.Ahead);
        const double Clear=Smooth(Reach*.4,Reach*1.3,Depth)*(Lens.bCalm ? .5 : 1.0);
        const int32 Sides=Lens.bLow ? 14 : 40;
        TArray<FNode> Ring;
        Ring.SetNum(Sides+1);
        const auto Front=[&](const FVector& Middle,const FVector& X,const FVector& Y,const FVector& Tilt,
            double Radius,double Band,const float* Hue,double White,double Alpha,double Heat)
        {
            for (int32 I=0;I<=Sides;++I)
            {
                const double Angle=Tau*I/Sides;
                const FVector Out=X*FMath::Cos(Angle)+Y*FMath::Sin(Angle);
                const double Favour=FVector::DotProduct(Out,Push);
                // Seeded gaps leave a few uneven arcs, so no front reads as a perfect circle.
                // The ground wave also stays off directions without any ground.
                const double Gap=Smooth(-.5,.7,FMath::Sin(2.0*Angle+Tau*Burst.Seed)+.7*FMath::Sin(3.0*Angle-9.0*Burst.Seed));
                const bool bVoid=!Tilt.IsZero() && !Holds(Burst,Angle);
                const double Ragged=(bVoid ? .1 : .15+.85*Gap)*(.82+.18*FMath::Sin(5.0*Angle+Tau*Burst.Seed)*FMath::Sin(3.0*Angle+4.0));
                const double Power=(.3+.7*Smooth(-.5,.8,Favour+Even))*Ragged;
                FNode& Node=Ring[I];
                Node.At=Middle+Out*(Radius*(1.0+.2*Favour+.05*FMath::Sin(4.0*Angle+11.0*Burst.Seed)));
                // Arcs swell and thin out like brush strokes instead of forming an even band.
                Node.Side=(Out+Tilt)*(Band*(Lens.bLow ? 1.0 : .4+.75*Ragged));
                Node.Colour=Tinted(Hue,White,Alpha*Power);
                Node.Tone=FVector2D(1.25,Heat*Power);
            }
            Strip(Batch,Ring);
        };
        const double Brief=ShellSpan(Reach);
        // On Low the ground wave alone has to do, which pays for most of Bound.
        if (Age<Brief && (!Lens.bLow || Burst.Ground<.5f))
        {
            const double T=Age/Brief;
            Front(Centre,Lens.Right,Lens.Up,FVector::ZeroVector,Reach*(.35+.45*T*(2.0-T)),Reach*(.1-.07*T),
                Burst.Hue,.3,.5*Clear*(1.0-T)*(1.0-T),.45);
        }
        const double Long=.42+.0007*Reach;
        if (Burst.Ground>.5f && Age<Long)
        {
            const double T=Age/Long;
            const double Left=1.0-T;
            const double Band=Reach*(.07+.07*T);
            const float Early=static_cast<float>(.65*(1.0-Smooth(0.0,.4,T)));
            float Rim[3];
            for (int32 Channel=0;Channel<3;++Channel)
            {
                Rim[Channel]=FMath::Lerp(.5f*Burst.Dust[Channel],Burst.Hue[Channel],Early);
            }
            const FVector Foot(Centre.X,Centre.Y,2.0*Burst.Floor+8.0+.35*Band);
            Front(Foot,FVector::ForwardVector,FVector::RightVector,FVector(0.0,0.0,.35),Reach*(.35+.4*(1.0-Left*Left*Left)),Band,
                Rim,0.0,.6*Clear*Left*FMath::Sqrt(Left),.45*Left*Left*Left);
        }
        const double Weight=WeightShare(Burst);
        const double Swell=(Age-.15)/(.6+.0009*Reach);
        if (!Lens.bLow && Weight>.05 && Burst.Ground>.5f && Swell>0.0 && Swell<1.0)
        {
            const double Left=1.0-Swell;
            const double Band=Reach*(.09+.06*Swell);
            const FVector Foot(Centre.X,Centre.Y,2.0*Burst.Floor+8.0+.35*Band);
            Front(Foot,FVector::ForwardVector,FVector::RightVector,FVector(0.0,0.0,.35),Reach*(.35+.4*(1.0-Left*Left)),Band,
                Burst.Dust,0.0,.42*Weight*Clear*Smooth(.15,.4,Swell)*Left,0.0);
        }
    }

    // Laid under a pale thread, so it shows on snow and tiles as well as on dark planks.
    constexpr float Ink[3]={.035f,.024f,.034f};

    // The reach that the host sent, laid out as one plied thread over a dark edge. It opens
    // within five ticks and then holds still, so a cat beside it can be told from one inside.
    // Only the stroke adapts to the picture. The outer rim of the thread is the reach itself.
    static void Bound(const FBurst& Burst,const FLens& Lens,FBatch& Batch)
    {
        constexpr double Span=.46;
        const double Age=Burst.Age;
        if (Age>=Span) return;
        const bool bPellet=IsPellet(Burst);
        const bool bAir=Burst.Ground<.5f;
        const double Reach=2.0*Burst.Reach;
        const FVector Centre=Place(Burst.At);
        const FVector Middle=bAir ? Centre : FVector(Centre.X,Centre.Y,2.0*Burst.Floor+5.0);
        const double Depth=FVector::DotProduct(Middle-Lens.Eye,Lens.Ahead);
        const double Shown=(Lens.bCalm ? .42 : .85)*Smooth(0.0,.04,Age)*(1.0-Smooth(.26,Span,Age))*Smooth(.4*Reach,1.3*Reach,Depth);
        if (Shown<.02) return;
        const double Half=FMath::Min(.16*Reach,FMath::Max(.014*Reach,.0019*Tall(Lens,Middle)));
        const double Radius=Reach*(.4+.6*Smooth(0.0,.085,Age))-Half;
        const int32 Sides=Lens.bLow ? (bPellet ? 12 : 16) : bPellet ? 24 : 40;
        const FVector X=bAir ? Lens.Right : FVector::ForwardVector;
        const FVector Y=bAir ? Lens.Up : FVector::RightVector;
        float Hue[3];
        Woolly(Burst.Hue,Hue);
        TArray<FNode> Under,Thread;
        Under.SetNum(Sides+1);
        Thread.SetNum(Sides+1);
        for (int32 I=0;I<=Sides;++I)
        {
            const double Angle=Tau*I/Sides;
            const FVector Out=X*FMath::Cos(Angle)+Y*FMath::Sin(Angle);
            const FVector Run=Y*FMath::Cos(Angle)-X*FMath::Sin(Angle);
            FNode Node;
            Node.At=Middle+Out*Radius;
            // Facing the lens keeps the stroke even at a flat angle.
            const FVector Side=FVector::CrossProduct(Run,Node.At-Lens.Eye).GetSafeNormal();
            // Past an edge there is no ground to mark, so only a hint closes the circle.
            const double Power=Shown*(bAir || Holds(Burst,Angle) ? 1.0 : .3)*Sidestep(Lens,Node.At,Half);
            Node.Side=Side*(2.1*Half);
            Node.Colour=Tinted(Ink,0.0,.6*Power);
            Node.Tone=FVector2D(1.0,0.0);
            Under[I]=Node;
            // Two plies: the width swings from node to node, the radius does not.
            Node.Side=Side*(I%2==0 ? Half : .7*Half);
            Node.Colour=Tinted(Hue,.35,Power);
            Node.Tone=FVector2D(1.1,.25*(1.0-Smooth(.05,.2,Age)));
            Thread[I]=Node;
        }
        Strip(Batch,Under);
        Strip(Batch,Thread);
    }

    constexpr int32 FlingCount=12;
    constexpr double FlingPull=430.0;
    // Launch velocity of one burning fragment, shared by the arcs and the smoke they leave.
    static FVector Fling(const FBurst& Burst,int32 Index,int32 Count)
    {
        const double A=Dice(Burst.Seed,Index,5);
        const double B=Dice(Burst.Seed,Index,6);
        const double D=Dice(Burst.Seed,Index,7);
        const double Turn=Tau*(Index+.7*B)/Count;
        const double Force=FMath::Clamp(6.2*Burst.Reach,150.0,520.0);
        const FVector Push(Burst.Lead[0],Burst.Lead[1],0.0);
        return (FVector(FMath::Cos(Turn),FMath::Sin(Turn),.5+1.2*D)+Push*.7)*(Force*(.55+.45*A));
    }

    // Ends of yarn on ballistic arcs. Each head stays on its true path and the thread behind it
    // curls, so they read as wool that was torn loose and not as white speed lines.
    static void Arcs(const FBurst& Burst,const FLens& Lens,double Pull,FBatch& Batch)
    {
        const double Age=Burst.Age;
        const bool bPellet=IsPellet(Burst);
        const int32 Count=Lens.bLow ? (bPellet ? 2 : 4) : bPellet ? 5 : FlingCount;
        const int32 Steps=Lens.bLow ? 3 : 6;
        const double Settled=Calming(Age);
        const FVector Centre=Place(Burst.At);
        const double Hair=.0012*Tall(Lens,Centre);
        const double Bend=FMath::Clamp(.13*Burst.Reach,1.5,7.0);
        float Yarn[3];
        Woolly(Burst.Hue,Yarn);
        TArray<FNode> Nodes;
        for (int32 I=0;I<Count;++I)
        {
            const double A=Dice(Burst.Seed,I,5);
            const double B=Dice(Burst.Seed,I,6);
            const double D=Dice(Burst.Seed,I,7);
            const double T=Age/(.42+(Lens.bLow ? .3 : .6)*A);
            if (T>=1.0) continue;
            const FVector Throw=Fling(Burst,I,Count);
            const auto Path=[&](double Time)
            {
                return Centre+Throw*Time-FVector(0.0,0.0,.5*Pull*FlingPull*Time*Time);
            };
            const double Tail=FMath::Min(Age,(.08+.1*B)*(Lens.bLow ? 1.0 : 1.25));
            // The heavy fragments are the ones that drag smoke, see Fingers.
            const double Bulk=!Lens.bLow && I%3==0 ? 1.5 : 1.0;
            const FVector Waist=Path(Age-.5*Tail);
            const FVector Loop=FVector::CrossProduct(Throw,Waist-Lens.Eye).GetSafeNormal()*Bend;
            const double Mild=Sidestep(Lens,Waist,Bend);
            Nodes.SetNum(Steps+1);
            for (int32 K=0;K<=Steps;++K)
            {
                const double Back=static_cast<double>(K)/Steps;
                FNode& Node=Nodes[K];
                Node.At=Path(Age-Tail*Back)+Loop*(Back*FMath::Sin((Lens.bLow ? 3.6 : 7.5)*Back+Tau*D));
                Node.Half=FMath::Max(Hair,Bulk*(1.2+1.3*D)*(1.0-.4*T))*(K==0 ? .5 : 1.0-.55*Back);
                float Hue[3];
                Ember(Yarn,Lens.bLow ? 1.0 : (1.0-.4*Back)*(1.0-.6*T*T),Hue);
                Node.Colour=Tinted(Hue,.25*(1.0-Back)*(1.0-T),.95*(1.0-T*T)*(1.0-Back*Back)*Mild*Spared(Lens,Node.At,Node.Half,Settled));
                Node.Tone=FVector2D(1.35,.7*(1.0-Back)*(1.0-.7*T));
            }
            Ribbon(Batch,Nodes,Lens.Eye);
        }
    }

    // Every third fragment drags a finger of smoke. A puff stays where the fragment left it,
    // then widens, curls and dissolves, so the blast keeps a clear outline after the flash.
    static void Fingers(const FBurst& Burst,const FLens& Lens,TArray<FPuff>& Puffs,double Pull=1.0)
    {
        if (IsPellet(Burst)) return;
        constexpr int32 Beads=4;
        const double Reach=2.0*Burst.Reach;
        const FVector Centre=Place(Burst.At);
        const FVector Breeze(Burst.Wind[0],Burst.Wind[1],0.0);
        float Hue[3];
        Ashen(Burst,.6,Hue);
        for (int32 I=0;I<FlingCount;I+=3)
        {
            const double A=Dice(Burst.Seed,I,5);
            const FVector Throw=Fling(Burst,I,FlingCount);
            for (int32 K=0;K<Beads;++K)
            {
                const double Birth=.8*(.42+.6*A)*(K+1)/Beads;
                const double Time=Burst.Age-Birth;
                const double Hold=FMath::Min(.9,.95*Burst.Life-Birth);
                if (Time<=0.0 || Time>=Hold) continue;
                const FVector Spot=Centre+Throw*Birth-FVector(0.0,0.0,.5*Pull*FlingPull*Birth*Birth);
                if (Burst.Ground>.5f && Spot.Z<2.0*Burst.Floor) continue;
                const double T=Time/Hold;
                const double B=Dice(Burst.Seed,I*Beads+K,20);
                const double Open=1.0-FMath::Exp(-2.4*Time);
                const double Coil=1.7*K+Tau*A+2.2*Open;
                FPuff Puff;
                Puff.At=Spot+FVector(FMath::Cos(Coil),FMath::Sin(Coil),.8)*(.09*Reach*Open)+Breeze*(34.0*Time*Time);
                Puff.Half=Reach*(.13-.018*K)*(.45+.9*Open+.2*B);
                Puff.Part=.5;
                Puff.Settled=Calming(Burst.Age);
                Puff.Tone=FVector2D(.3+.1*B,.55*(1.0-Smooth(0.0,.22,Time)));
                Puff.Flow=FVector2D(3.0*A-1.5,3.0*B-1.5-.35*Time);
                Puff.Drift=FVector2D(3.0*B-1.5+.6*Time,.7*Smooth(.35,1.0,T));
                Release(Lens,Puffs,Puff,Hue,(Lens.bCalm ? .3 : .5)*Smooth(0.0,.06,Time)*(1.0-T*T));
            }
        }
    }

    // One continuous tapered ribbon per projectile: a soft halo, a hot core near the
    // head and, on the high preset, a thin wisp of smoke along the older part.
    static void Trails(const TArray<FKnot>& Knots,const FLens& Lens,FBatch& Batch,TArray<FPuff>* Puffs)
    {
        TArray<FNode> Halo,Core;
        int32 Wisps=0;
        int32 First=0;
        while (First<Knots.Num())
        {
            int32 End=First+1;
            while (End<Knots.Num() && Knots[End].Width>=0.f) ++End;
            Halo.Reset();
            Core.Reset();
            for (int32 K=First;K<End;++K)
            {
                const FKnot& Knot=Knots[K];
                const double Fade=FMath::Clamp(static_cast<double>(Knot.Fade),0.0,1.0);
                const double Wide=2.0*FMath::Abs(Knot.Width);
                FNode Node;
                Node.At=Place(Knot.At);
                Node.Side=FVector::ZeroVector;
                // The chase camera flies through the far end of the ribbon.
                const double Clear=Smooth(30.0,150.0,FVector::DotProduct(Node.At-Lens.Eye,Lens.Ahead));
                // Both the uneven edge and the curl of the smoke are tied to the map, not to the slot.
                const double Old=1.0-Fade;
                const double Coil=.022*(Node.At.X+Node.At.Y+.5*Node.At.Z)+2.4*Old;
                float Hue[3];
                Ember(Knot.Hue,Lens.bLow ? 1.0 : Fade,Hue);
                Node.Half=Wide*(Lens.bLow ? 1.0 : 1.0+.25*Old*FMath::Sin(2.0*Coil));
                Node.Colour=Tinted(Hue,0.0,(Lens.bLow ? .55 : .34)*Fade*Clear);
                Node.Tone=FVector2D(1.0,0.0);
                Halo.Add(Node);
                if (Lens.bLow) continue;
                // White-hot only just behind the head, then through the weapon colour to embers.
                Node.Half=Wide*(.12+.26*Fade*Fade);
                Node.Colour=Tinted(Hue,.7*Smooth(.72,1.0,Fade),.92*Fade*(.35+.65*Fade)*Clear);
                Node.Tone=FVector2D(1.35,.85*Fade);
                Core.Add(Node);
                if (!Puffs || Knot.Smoke<=0.f || Fade>.82 || Wisps>=MaxWisps) continue;
                ++Wisps;
                // A knot moves up one slot per step, but its place on the map is fixed.
                const double Key=.137*Knot.At[0]+.211*Knot.At[2];
                FPuff Puff;
                // Older smoke winds into a loose corkscrew.
                Puff.At=Node.At+FVector(FMath::Cos(Coil),FMath::Sin(Coil),.6)*(13.0*Old);
                Puff.Half=7.0+30.0*Old;
                Puff.Part=.45;
                Puff.Tone=FVector2D(.42,0.0);
                Puff.Flow=FVector2D(3.0*Dice(Key,0,1)-1.5,3.0*Dice(Key,0,2)-1.5);
                Puff.Drift=FVector2D(3.0*Dice(Key,0,3)-1.5+.5*(1.0-Fade),.25+.5*(1.0-Fade));
                Release(Lens,*Puffs,Puff,Knot.Hue,.3*Knot.Smoke*Smooth(0.0,.35,Fade));
            }
            Ribbon(Batch,Halo,Lens.Eye);
            Ribbon(Batch,Core,Lens.Eye);
            First=End;
        }
    }

    // Sparks stretch along their own flight path and round off again as they slow down. Only the
    // border of the picture gets the long dashes. In the middle, where the hit is, they stay
    // short, and they thin out in front of cats and right before the lens.
    static void Flecks(const TArray<FFleck>& List,const FLens& Lens,FBatch& Batch)
    {
        for (const FFleck& Fleck:List)
        {
            const FVector At=Place(Fleck.At);
            const FVector Offset=At-Lens.Eye;
            const double Depth=FVector::DotProduct(Offset,Lens.Ahead);
            double Shown=Fleck.Alpha*Smooth(14.0,80.0,Depth);
            if (Shown<.01) continue;
            double Border=1.0;
            if (Lens.Slope>0.0)
            {
                // Half the width of a 16:9 picture. A wider one only starts its border earlier.
                const double High=Lens.Slope*Depth;
                Border=Smooth(.5,.85,FMath::Max(FMath::Abs(FVector::DotProduct(Offset,Lens.Right))/(1.78*High),
                    FMath::Abs(FVector::DotProduct(Offset,Lens.Up))/High));
            }
            const FVector Speed=Place(Fleck.Speed);
            const FVector Sweep=Speed-Lens.Ahead*FVector::DotProduct(Speed,Lens.Ahead);
            const double Pace=Sweep.Size();
            const double Size=FMath::Max(.1,2.0*Fleck.Size);
            // Short dashes. Longer ones tangle into white threads around a blast.
            const double Stretch=FMath::Clamp(.022*Pace/Size,1.0,1.7+2.8*Border);
            Shown*=Sidestep(Lens,At,Size*Stretch);
            const FVector Run=Pace>1.0 ? Sweep/Pace : Lens.Up;
            const FVector Y=Run*(Size*Stretch);
            const FVector X=FVector::CrossProduct(Run,Lens.Ahead)*(Size*FMath::Max(.55,1.0/FMath::Sqrt(Stretch)));
            const double Swift=1.0-1.0/Stretch;
            const FColor Colour=Tinted(Fleck.Hue,0.0,Shown);
            const FVector2D Tone(1.0+.4*Swift,.9*Swift);
            Batch.Add(At-X-Y,Colour,FVector2D(0.0,0.0),Tone);
            Batch.Add(At+X-Y,Colour,FVector2D(1.0,0.0),Tone);
            Batch.Add(At+X+Y,Colour,FVector2D(1.0,1.0),Tone);
            Batch.Add(At-X+Y,Colour,FVector2D(0.0,1.0),Tone);
        }
    }

    // Sun, haze and terrain type for the pieces that a blast tears out of the ground.
    struct FMatter
    {
        FVector Sunlit=FVector::UpVector;
        FLinearColor Key=FLinearColor::White;
        FLinearColor Fill=FLinearColor::Black;
        // Planks only. Slat is the share of splinters on mixed ground.
        bool bTimber=false;
        double Slat=0.0;
        // Restitution, size and gloss of a chip.
        double Spring=.36;
        double Girth=1.0;
        double Shine=0.0;
        // Terminal speed of flakes and flocks. Zero falls freely.
        double Sink=0.0;
        // How much dust hangs over a hit and how long coals glow in the crater.
        double Dusty=1.0;
        double Smoulder=1.0;
        // Gravity of the place, one on earth.
        double Pull=1.0;
        // Fresh breaks show their own colour under the dust of the level.
        FLinearColor Tint=FLinearColor::White;
        float Dye=0.f;
    };
    static FMatter Quarry(const FString& Site)
    {
        FMatter Matter;
        if (Site==TEXT("tavern")) Matter.bTimber=true;
        else if (Site==TEXT("pirates"))
        {
            Matter.bTimber=true;
            Matter.Dusty=.8;
        }
        else if (Site==TEXT("harbor"))
        {
            // Sand between wet planks.
            Matter.Slat=.6;
            Matter.Spring=.24;
            Matter.Smoulder=.6;
        }
        else if (Site==TEXT("market")) Matter.Slat=.35;
        else if (Site==TEXT("kitchen") || Site==TEXT("bath"))
        {
            // Enamel and tiles jump high, glint and leave little dust.
            Matter.Tint=FLinearColor(.93f,.94f,.92f);
            Matter.Dye=.6f;
            Matter.Shine=.8;
            Matter.Spring=.46;
            Matter.Dusty=.65;
            Matter.Smoulder=.5;
        }
        else if (Site==TEXT("rooftops"))
        {
            Matter.Tint=FLinearColor(.56f,.27f,.19f);
            Matter.Dye=.45f;
            Matter.Slat=.2;
            Matter.Shine=.2;
            Matter.Spring=.42;
        }
        else if (Site==TEXT("abbey"))
        {
            // Blocks drop heavily, and the mortar turns to dust.
            Matter.Girth=1.25;
            Matter.Spring=.2;
            Matter.Dusty=1.3;
            Matter.Smoulder=.6;
        }
        else if (Site==TEXT("lounge"))
        {
            // Stuffing from the cushions floats down.
            Matter.Tint=FLinearColor(.95f,.9f,.82f);
            Matter.Dye=.65f;
            Matter.Girth=1.15;
            Matter.Sink=62.0;
            Matter.Dusty=.7;
        }
        else if (Site==TEXT("aquarium"))
        {
            Matter.Girth=.65;
            Matter.Spring=0.0;
            Matter.Dusty=1.2;
            Matter.Smoulder=.3;
        }
        else if (Site==TEXT("winter"))
        {
            Matter.Tint=FLinearColor(.9f,.95f,1.f);
            Matter.Dye=.75f;
            Matter.Shine=.35;
            Matter.Sink=150.0;
            Matter.Dusty=1.35;
            Matter.Smoulder=.2;
        }
        else if (Site==TEXT("orbit"))
        {
            // Without air nothing glows on, and every piece takes its time to come down.
            Matter.Pull=.54;
            Matter.Spring=.42;
            Matter.Dusty=.8;
            Matter.Smoulder=0.0;
        }
        return Matter;
    }
    // With the middle of M_Spark on all four corners a quad stays solid up to its edges.
    static void Facet(FBatch& Batch,const FVector& A,const FVector& B,const FVector& C,const FVector& D,
        const FColor& Colour,const FVector2D& Tone)
    {
        const FVector2D Middle(.5,.5);
        Batch.Add(A,Colour,Middle,Tone);
        Batch.Add(B,Colour,Middle,Tone);
        Batch.Add(C,Colour,Middle,Tone);
        Batch.Add(D,Colour,Middle,Tone);
    }
    // These quads are unlit, so each facet gets its share of sun and haze here.
    static FColor Shade(const FMatter& Matter,const FLinearColor& Raw,double Facing,double Alpha)
    {
        const FLinearColor Lit=Raw*(Matter.Fill*.8f+Matter.Key*static_cast<float>(FMath::Max(0.0,Facing)));
        const float Hue[3]={FMath::Min(Lit.R,1.f),FMath::Min(Lit.G,1.f),FMath::Min(Lit.B,1.f)};
        return Tinted(Hue,0.0,Alpha);
    }
    // One camera-facing round dot.
    static void Dot(FBatch& Batch,const FLens& Lens,const FVector& At,double Size,const FColor& Colour,const FVector2D& Tone)
    {
        const FVector X=Lens.Right*Size;
        const FVector Y=Lens.Up*Size;
        Batch.Add(At-X-Y,Colour,FVector2D(0.0,0.0),Tone);
        Batch.Add(At+X-Y,Colour,FVector2D(1.0,0.0),Tone);
        Batch.Add(At+X+Y,Colour,FVector2D(1.0,1.0),Tone);
        Batch.Add(At-X+Y,Colour,FVector2D(0.0,1.0),Tone);
    }
    // Two axes across the line of a blow.
    static void Square(const FVector& Way,FVector& X,FVector& Y)
    {
        X=FVector::CrossProduct(Way,FMath::Abs(Way.Z)>.9 ? FVector::ForwardVector : FVector::UpVector).GetSafeNormal();
        Y=FVector::CrossProduct(X,Way);
    }
    // A broken ring around that line, opened like a shallow dish.
    static void Collar(FBatch& Batch,const FVector& Middle,const FVector& Way,double Radius,double Band,double Seed,
        int32 Sides,const FLinearColor& Hue,double White,double Alpha,double Heat)
    {
        if (Alpha<.012) return;
        const float Raw[3]={Hue.R,Hue.G,Hue.B};
        FVector X,Y;
        Square(Way,X,Y);
        TArray<FNode> Ring;
        Ring.SetNum(Sides+1);
        for (int32 I=0;I<=Sides;++I)
        {
            const double Angle=Tau*I/Sides;
            const FVector Out=X*FMath::Cos(Angle)+Y*FMath::Sin(Angle);
            const double Gap=.2+.8*Smooth(-.7,.5,FMath::Sin(2.0*Angle+Tau*Seed)+.6*FMath::Sin(3.0*Angle-7.0*Seed));
            FNode& Node=Ring[I];
            Node.At=Middle+Out*Radius;
            Node.Side=(Out-Way*.5)*(Band*Gap);
            Node.Colour=Tinted(Raw,White,Alpha*Gap);
            Node.Tone=FVector2D(1.2,Heat*Gap);
        }
        Strip(Batch,Ring);
    }
    // Uneven spikes in the plane of the picture, long and short in turn.
    static void Prongs(FBatch& Batch,const FLens& Lens,const FVector& Middle,double Seed,int32 Count,double Inner,double Long,
        double Girth,const FLinearColor& Hue,double White,double Alpha,double Heat)
    {
        const float Raw[3]={Hue.R,Hue.G,Hue.B};
        const FColor Colour=Tinted(Raw,White,Alpha);
        for (int32 I=0;I<Count;++I)
        {
            const double Turn=Tau*(Seed+(I+.5*Dice(Seed,I,31))/Count);
            const FVector Run=Lens.Right*FMath::Cos(Turn)+Lens.Up*FMath::Sin(Turn);
            const double Length=Long*(I%2==0 ? 1.0 : .62);
            const FVector Root=Middle+Run*Inner;
            const FVector Waist=Root+Run*(.3*Length);
            const FVector Side=FVector::CrossProduct(Run,Lens.Ahead)*Girth;
            Facet(Batch,Root,Waist+Side,Root+Run*Length,Waist-Side,Colour,FVector2D(1.6,Heat));
        }
    }
    // The same path for a flake or a flock: air brakes the throw, then it sinks evenly.
    static FVector2D Flutter(double Time,double Along,double Climb,double Height,double Sink,bool bFloor)
    {
        constexpr double Brake=3.4;
        const double Spent=(1.0-FMath::Exp(-Brake*Time))/Brake;
        const double Over=Height+(Climb+Sink)*Spent-Sink*Time;
        return FVector2D(Along*Spent,bFloor ? FMath::Max(0.0,Over) : Over);
    }
    // Distance along the throw and height over the floor, with two shrinking hops. Solved
    // from time alone, so any frame can be drawn without the ones before it.
    static FVector2D Hop(double Time,double Along,double Climb,double Height,double Gravity,bool bFloor,double Spring=.36)
    {
        double Travel=0.0;
        for (int32 Leg=0;Leg<3;++Leg)
        {
            const double Air=bFloor ? (Climb+FMath::Sqrt(Climb*Climb+2.0*Gravity*Height))/Gravity : Time;
            const double Step=FMath::Min(Time,Air);
            Travel+=Along*Step;
            Height+=Climb*Step-.5*Gravity*Step*Step;
            Time-=Step;
            if (Time<=0.0) break;
            Climb=Spring*(Gravity*Step-Climb);
            Along*=.5;
            Height=0.0;
        }
        return FVector2D(Travel,Height);
    }

    // A blast that fills only a few percent of the picture gets an upright thread with a pompom.
    // It marks the place for the shooter and has no width that could pass for a radius.
    static void Pin(const TArray<FBurst>& Bursts,int32 Index,const FLens& Lens,FBatch& Batch)
    {
        constexpr double Span=.7;
        const FBurst& Burst=Bursts[Index];
        const double Age=Burst.Age;
        if (Age>=Span) return;
        const FVector Centre=Place(Burst.At);
        const double View=Tall(Lens,Centre);
        if (View<=1.0) return;
        const double Reach=2.0*Burst.Reach;
        const double Shown=(Lens.bCalm ? .42 : .9)*(1.0-Smooth(.04,.07,Reach/View))*Smooth(0.0,.04,Age)*(1.0-Smooth(.42,Span,Age));
        if (Shown<.02) return;
        // One pin is enough for a charge that lands in one place.
        for (int32 I=0;I<Index;++I)
        {
            if (FMath::Abs(Bursts[I].Age-Burst.Age)<.12f && FVector::Dist(Place(Bursts[I].At),Centre)<.08*View) return;
        }
        // The thread starts above the cat that was hit and rolls up from below.
        const double Low=.8*Reach;
        const double Length=FMath::Max(.5*Reach,.075*View-Low);
        const double Top=Low+Length*(1.0-FMath::Exp(-18.0*Age));
        const double Foot=FMath::Min(Top,Low+.6*Length*Smooth(.3,Span,Age));
        const int32 Steps=Lens.bLow ? 2 : 4;
        const double Power=Shown*Sidestep(Lens,Centre+FVector(0.0,0.0,.5*(Foot+Top)),.01*View);
        float Hue[3];
        Woolly(Burst.Hue,Hue);
        TArray<FNode> Nodes;
        Nodes.SetNum(Steps+1);
        for (int32 K=0;K<=Steps;++K)
        {
            const double Rise=static_cast<double>(K)/Steps;
            const double Sway=.005*View*Rise*FMath::Sin(4.0*Rise+6.0*Age+Tau*Burst.Seed);
            Nodes[K].At=Centre+Lens.Right*Sway+FVector(0.0,0.0,Foot+(Top-Foot)*Rise);
        }
        const FVector Tip=Nodes[Steps].At;
        for (const bool bInk:{true,false})
        {
            const FColor Colour=bInk ? Tinted(Ink,0.0,.6*Power) : Tinted(Hue,.3,Power);
            const FVector2D Tone(bInk ? 1.0 : 1.1,0.0);
            for (FNode& Node:Nodes)
            {
                Node.Half=(bInk ? .0034 : .0017)*View;
                Node.Colour=Colour;
                Node.Tone=Tone;
            }
            Ribbon(Batch,Nodes,Lens.Eye);
            Dot(Batch,Lens,Tip,(bInk ? .0115 : .0085)*View,Colour,Tone);
        }
    }

    // A crisp, uneven star for the first tenth of a second, in the colour of the weapon.
    // It gets thinner instead of fading and leans the way the projectile was going. No spike
    // leaves the reach of the blast. Share dims the later stars of a volley, see Repeat.
    static void Star(const FBurst& Burst,const FLens& Lens,double Share,FBatch& Batch)
    {
        constexpr double Brief=.11;
        if (IsPellet(Burst) || Burst.Age>=Brief) return;
        const double T=Burst.Age/Brief;
        const double Reach=2.0*Burst.Reach;
        const FVector Centre=Place(Burst.At);
        const FVector Push(Burst.Lead[0],Burst.Lead[1],0.0);
        const double Clear=Smooth(.4*Reach,1.3*Reach,FVector::DotProduct(Centre-Lens.Eye,Lens.Ahead));
        // Above low, thin hot cores carry the white and the outer spikes keep the colour.
        const double Shown=(Lens.bCalm ? .4 : .75)*Clear*Share;
        const double Start=.22+.5*T;
        const int32 Count=Lens.bLow ? 3 : 7;
        for (int32 I=0;I<Count;++I)
        {
            const double Turn=Tau*(Burst.Seed+(I+.6*Dice(Burst.Seed,I,8))/Count);
            const FVector Run=Lens.Right*FMath::Cos(Turn)+Lens.Up*FMath::Sin(Turn);
            const double Long=Reach*FMath::Min(.98-Start,
                (.3+.4*Dice(Burst.Seed,I,9))*(Lens.bLow ? 1.0 : (I%2==0 ? 1.3 : .65))*(1.0+.5*FVector::DotProduct(Run,Push)));
            const FVector Root=Centre+Run*(Reach*Start);
            const FVector Waist=Root+Run*(.28*Long);
            const FVector Side=FVector::CrossProduct(Run,Lens.Ahead)*(.06*Reach*(1.0-T));
            const double Power=Shown*Sidestep(Lens,Waist,.06*Reach);
            Facet(Batch,Root,Waist+Side,Root+Run*Long,Waist-Side,Tinted(Burst.Hue,(Lens.bLow ? .35 : .14)*(1.0-T),Power),FVector2D(1.4,.5*(1.0-T)));
            if (Lens.bLow) continue;
            Facet(Batch,Root,Waist+Side*.4,Root+Run*(.62*Long),Waist-Side*.4,Tinted(Burst.Hue,.55*(1.0-T),Power),FVector2D(1.5,.7*(1.0-T)));
        }
    }

    // A charge of claw shot scores three parallel scratches instead of a star. They open from
    // one end and close towards the other, so the hit reads as a swipe.
    static void Rake(const FBurst& Burst,const FLens& Lens,FBatch& Batch)
    {
        constexpr double Brief=.22;
        if (!IsPellet(Burst) || Burst.Age>=Brief) return;
        const double T=Burst.Age/Brief;
        const double Reach=2.0*Burst.Reach;
        const FVector Centre=Place(Burst.At)-Lens.Ahead*6.0;
        const double Shown=(Lens.bCalm ? .45 : .9)*Smooth(12.0,70.0,FVector::DotProduct(Centre-Lens.Eye,Lens.Ahead));
        if (Shown<.02) return;
        const double Slant=Tau*(.09+.07*Burst.Seed);
        const FVector Run=Lens.Right*FMath::Cos(Slant)+Lens.Up*FMath::Sin(Slant);
        const FVector Across=FVector::CrossProduct(Run,Lens.Ahead);
        const double Head=1.6*Smooth(-.35,.45,T)-.6;
        const double Tail=2.0*Smooth(.35,1.05,T)-1.0;
        float Hue[3];
        Woolly(Burst.Hue,Hue);
        const FColor Colour=Tinted(Hue,.55*(1.0-T),Shown);
        // Far away the scratches get wider but not longer, and they stay within the reach.
        const double Girth=FMath::Min(.13*Reach,FMath::Max(.06*Reach,.0032*Tall(Lens,Centre)));
        for (int32 I=-1;I<=1;++I)
        {
            const double Long=Reach*(I==0 ? .98 : .85);
            const FVector Middle=Centre+Across*(.36*Reach*I);
            const FVector From=Middle+Run*(Long*Tail);
            const FVector To=Middle+Run*(Long*Head);
            const FVector Waist=FMath::Lerp(From,To,.6);
            const FVector Side=Across*(Girth*(1.0-.5*T));
            Facet(Batch,From,Waist+Side,To,Waist-Side,Colour,FVector2D(1.4,.6*(1.0-T)));
        }
    }

    // The crown: slim splinters on timber, blunt chips elsewhere, flakes of snow or stuffing
    // that sink, drops on open water. Pieces leave just after the flash, still tinted by it,
    // and land while the smoke rolls.
    static void Shards(const FBurst& Burst,const FLens& Lens,const FMatter& Matter,FBatch& Batch)
    {
        const double Gravity=620.0*Matter.Pull;
        const bool bWet=OnWater(Burst);
        const bool bPellet=IsPellet(Burst);
        const double Fire=FireShare(Burst);
        const double Span=FMath::Min(bWet ? 1.0 : bPellet ? .9 : Matter.Sink>0.0 || Matter.Pull<.9 ? 1.9 : 1.5,Burst.Life-.05);
        if (Burst.Ground<.5f || Burst.Age>=Span) return;
        const double Reach=2.0*Burst.Reach;
        const double Force=FMath::Clamp(5.4*Burst.Reach,130.0,430.0);
        const double Left=1.0-Smooth(Span-.3,Span,Burst.Age);
        const FVector Foot(2.0*Burst.At[0],2.0*Burst.At[2],2.0*Burst.Floor);
        const FVector Push(Burst.Lead[0],Burst.Lead[1],0.0);
        // A steep hit throws a tall crown, a flat one ploughs its chips forward.
        const double Steep=1.0-.35*FMath::Min(1.0,Push.Size());
        const FLinearColor Blaze(Burst.Hue[0],Burst.Hue[1],Burst.Hue[2]);
        FLinearColor Stock(Burst.Dust[0],Burst.Dust[1],Burst.Dust[2]);
        const FLinearColor Plank=Stock*.4f+FLinearColor(.6f,.3f,.12f)*.6f;
        if (!bWet) Stock=Stock*(1.f-Matter.Dye)+Matter.Tint*Matter.Dye;
        const int32 Count=Lens.bLow ? (bPellet ? 2 : 4) : bPellet ? 6 : 14+static_cast<int32>(5.0*WeightShare(Burst));
        const int32 Faces=Lens.bLow ? 1 : 2;
        for (int32 I=0;I<Count;++I)
        {
            const double A=Dice(Burst.Seed,I,10);
            const double B=Dice(Burst.Seed,I,11);
            const double D=Dice(Burst.Seed,I,12);
            const double Time=Burst.Age-.02-.06*B;
            if (Time<=0.0) continue;
            const double Turn=2.39996*I+Tau*Burst.Seed+.6*B;
            const FVector Out(FMath::Cos(Turn),FMath::Sin(Turn),0.0);
            const double Along=Force*(.3+.55*A)*(1.0+.5*FVector::DotProduct(Out,Push));
            const double Climb=Force*(.7+.65*D)*Steep;
            // Past an edge there is nothing to bounce on, so those pieces keep falling.
            const bool bFloor=!bWet && Holds(Burst,Turn);
            const bool bSliver=!bWet && (Matter.bTimber || Dice(Burst.Seed,I,21)<Matter.Slat);
            const bool bFlake=!bWet && !bSliver && Matter.Sink>0.0;
            const FVector2D Spot=bFlake ? Flutter(Time,1.3*Along,1.2*Climb,.06*Reach,Matter.Sink,bFloor)
                : Hop(Time,Along,Climb,.06*Reach,Gravity,bFloor,Matter.Spring);
            if (bWet && Spot.Y<=0.0) continue;
            const double Size=FMath::Clamp(.055*Reach,2.6,7.5)*(.6+.8*A)*Left*(bWet || bSliver ? 1.0 : Matter.Girth);
            const FVector Across(-Out.Y,Out.X,0.0);
            const double Sway=bFlake ? .06*Reach*FMath::Sin((2.5+2.0*B)*Time+Tau*D)*Smooth(0.0,.05*Reach,Spot.Y) : 0.0;
            const FVector At=Foot+Out*(.4*Reach+Spot.X)+Across*Sway+FVector(0.0,0.0,Spot.Y+.4*Size);
            // Drops of water stay as they are.
            const double Alpha=(Lens.bCalm ? .55 : 1.0)*Smooth(12.0,70.0,FVector::DotProduct(At-Lens.Eye,Lens.Ahead))
                *(bWet ? 1.0 : Spared(Lens,At,1.8*Size,Calming(Burst.Age)));
            if (Alpha<.02) continue;
            if (bWet)
            {
                const FVector Run=(Out*Along+FVector(0.0,0.0,Climb-Gravity*Time)).GetSafeNormal();
                const FVector Side=FVector::CrossProduct(Run,Lens.Ahead)*(.45*Size);
                Facet(Batch,At-Run*(1.9*Size),At+Side,At+Run*(.7*Size),At-Side,Shade(Matter,Stock,.7,.8*Alpha),FVector2D(1.15,0.0));
                continue;
            }
            const bool bCoal=I%3==0;
            const double Rate=bCoal ? (bSliver ? 1.5 : 2.6) : 8.0;
            const double Waft=bCoal ? .88+.12*FMath::Sin((5.0+4.0*A)*Time+Tau*D) : 1.0;
            // Cold loads leave their colour on the chips for a moment, but nothing glows on.
            const double Warm=.7*Waft*FMath::Exp(-FMath::Lerp(9.0,Rate,Fire)*Time)*(bFlake ? .45 : 1.0);
            const FLinearColor Raw=(bSliver ? Plank : Stock)*static_cast<float>(.5+.6*D);
            const FLinearColor Skin=Raw+(Blaze-Raw)*static_cast<float>(Warm);
            const double Length=(bSliver ? 1.8 : 1.0)*Size;
            const double Girth=(bSliver ? .34 : .8)*Size;
            // Spin follows the distance covered, so a chip that has come to rest lies still.
            const double Spin=Tau*B+Spot.X*(.05+.07*A);
            const double Lean=Tau*D+.4*Spin;
            const FVector Grain=Out*FMath::Cos(Spin)+FVector(0.0,0.0,FMath::Sin(Spin));
            const FVector Wide=Across*FMath::Cos(Lean)+FVector::CrossProduct(Grain,Across)*FMath::Sin(Lean);
            const FVector Thick=FVector::CrossProduct(Grain,Wide);
            // Two facets share a ridge and catch the sun differently as the chip turns.
            for (int32 Face=0;Face<Faces;++Face)
            {
                const double Hand=Face==0 ? 1.0 : -1.0;
                const FVector Rib=Wide*(Hand*Girth)-Thick*(.6*Girth);
                FVector Normal=(Thick+Wide*(.6*Hand)).GetSafeNormal();
                if (FVector::DotProduct(Normal,At-Lens.Eye)>0.0) Normal=-Normal;
                // Enamel, tiles and ice flash up when a facet mirrors the sun.
                double Glint=0.0;
                if (!Lens.bLow && !bSliver && Matter.Shine>0.0)
                {
                    const FVector Between=((Lens.Eye-At).GetSafeNormal()+Matter.Sunlit).GetSafeNormal();
                    Glint=Matter.Shine*FMath::Pow(FMath::Max(0.0,FVector::DotProduct(Normal,Between)),18.0);
                }
                Facet(Batch,At-Grain*Length,At+Grain*Length,At+Grain*(.45*Length)+Rib,At-Grain*(.7*Length)+Rib,
                    Shade(Matter,Skin+FLinearColor::White*static_cast<float>(Glint),FMath::Max(FVector::DotProduct(Normal,Matter.Sunlit),1.4*Warm),Alpha),
                    FVector2D(1.0+.5*Warm+.5*Glint,FMath::Max(.5*Warm,.6*Glint)));
            }
        }
    }

    // Open water answers with a ring of thin jets, a column that shoots up once the hollow
    // closes, foam that spreads and breaks up, and a few late bubbles.
    static void Geyser(const FBurst& Burst,const FLens& Lens,const FMatter& Matter,FBatch& Batch)
    {
        const double Age=Burst.Age;
        const double Life=FMath::Max(.1,static_cast<double>(Burst.Life));
        if (!OnWater(Burst) || Age>=Life) return;
        const double Reach=2.0*Burst.Reach;
        const double Gravity=620.0*Matter.Pull;
        const FVector Foot(2.0*Burst.At[0],2.0*Burst.At[2],2.0*Burst.Floor);
        const FVector Push(Burst.Lead[0],Burst.Lead[1],0.0);
        const FLinearColor Spray(Burst.Dust[0],Burst.Dust[1],Burst.Dust[2]);
        const double Shown=(Lens.bCalm ? .42 : .8)*(1.0-Smooth(.7*Life,Life,Age))
            *Smooth(20.0,110.0,FVector::DotProduct(Foot-Lens.Eye,Lens.Ahead));
        if (Shown<.02) return;
        const int32 Jets=IsPellet(Burst) ? 1 : Lens.bLow ? 3 : 8;
        const int32 Steps=Lens.bLow ? 2 : 5;
        TArray<FNode> Nodes;
        for (int32 I=0;I<Jets;++I)
        {
            const bool bColumn=I==0;
            const double A=Dice(Burst.Seed,I,22);
            const double B=Dice(Burst.Seed,I,23);
            const double Time=Age-(bColumn ? .07+.0007*Reach : .01+.05*B);
            const double Climb=FMath::Sqrt(2.0*Gravity*Reach*(bColumn ? 1.45 : .4+.5*A));
            const double Air=2.0*Climb/Gravity;
            if (Time<=0.0 || Time>=Air) continue;
            const double Turn=2.39996*I+Tau*Burst.Seed;
            const FVector Out=bColumn ? Push*.25 : FVector(FMath::Cos(Turn),FMath::Sin(Turn),0.0)+Push*.5;
            const double Along=Reach*(.55+.5*B);
            const double Pour=FMath::Min(Time,bColumn ? .32 : .2);
            const double Fade=Shown*(1.0-Smooth(.5,1.0,Time/Air));
            Nodes.SetNum(Steps+1);
            for (int32 K=0;K<=Steps;++K)
            {
                const double Back=static_cast<double>(K)/Steps;
                const double Past=Time-Pour*Back;
                FNode& Node=Nodes[K];
                Node.At=Foot+Out*((bColumn ? 0.0 : .35*Reach)+Along*Past)
                    +FVector(0.0,0.0,FMath::Max(0.0,Climb*Past-.5*Gravity*Past*Past));
                Node.Half=Reach*(bColumn ? .05+.1*Back : .022+.05*Back)*(1.0+.5*Time);
                Node.Colour=Shade(Matter,Spray,.75,Fade*(.4+.6*Back));
                Node.Tone=FVector2D(1.1,0.0);
            }
            Ribbon(Batch,Nodes,Lens.Eye);
        }
        // Foam outlives the front and sits right on the surface.
        const double Late=Age-.1;
        if (Late>0.0)
        {
            const FLinearColor Foam=Spray*(Matter.Fill*.8f+Matter.Key*.75f);
            const double Band=Reach*(.15-.06*Late/Life);
            const double Fade=.8*Shown*Smooth(0.0,.14,Late)*(1.0-Smooth(.35*Life,.95*Life,Age));
            const double Wide=1.0-FMath::Exp(-2.2*Late);
            Collar(Batch,Foot+FVector(0.0,0.0,4.0+.5*Band),FVector::UpVector,Reach*(.5+1.15*Wide),Band,Burst.Seed,Lens.bLow ? 12 : 36,Foam,0.0,Fade,0.0);
            if (!Lens.bLow) Collar(Batch,Foot+FVector(0.0,0.0,3.0+.35*Band),FVector::UpVector,Reach*(.2+.65*Wide),.7*Band,1.0-Burst.Seed,26,Foam,0.0,.6*Fade,0.0);
        }
        if (Lens.bLow || IsPellet(Burst)) return;
        constexpr int32 Bubbles=7;
        for (int32 I=0;I<Bubbles;++I)
        {
            const double A=Dice(Burst.Seed,I,24);
            const double B=Dice(Burst.Seed,I,25);
            const double D=Dice(Burst.Seed,I,26);
            const double T=(Age-Life*(.22+.5*(I+B)/Bubbles))/(.18+.2*A);
            if (T<=0.0 || T>=1.0) continue;
            const double Turn=2.39996*I+4.0*Burst.Seed;
            const double Size=FMath::Clamp(.034*Reach,2.2,5.5)*(.6+.7*D)*(.4+.6*Smooth(0.0,.5,T));
            const FVector At=Foot+FVector(FMath::Cos(Turn),FMath::Sin(Turn),0.0)*(Reach*(.15+.75*D))+FVector(0.0,0.0,.6*Size);
            const double Alpha=Shown*(1.0-Smooth(.86,1.0,T));
            // A pale skin and one highlight are enough to read as a bubble.
            Dot(Batch,Lens,At,Size,Shade(Matter,Spray,.5,.5*Alpha),FVector2D(1.0,0.0));
            Dot(Batch,Lens,At+(Lens.Up+Lens.Right*.6)*(.35*Size),.3*Size,Shade(Matter,FLinearColor::White,1.0,Alpha),FVector2D(1.5,.3));
        }
    }

    // Dust kicked along the ground in four uneven jets, each a head and a thinner follower.
    // Directions without ground stay clear. On water the host sends a cool mist colour.
    static void Kick(const FBurst& Burst,const FLens& Lens,const FMatter& Matter,TArray<FPuff>& Puffs)
    {
        const double Time=Burst.Age-.05;
        const double Span=FMath::Min(1.15,static_cast<double>(Burst.Life));
        if (Burst.Ground<.5f || Time<=0.0 || Time>=Span) return;
        const double Reach=2.0*Burst.Reach;
        const double Open=1.0-FMath::Exp(-3.4*Time);
        const double Gone=Smooth(.25*Span,Span,Time);
        const double Soot=OnWater(Burst) ? .6 : .4;
        const double Dusty=OnWater(Burst) ? 1.0 : Matter.Dusty;
        // Pellets raise the heads only.
        const int32 Stride=IsPellet(Burst) ? 2 : 1;
        const FVector Push(Burst.Lead[0],Burst.Lead[1],0.0);
        const FVector Foot=FVector(2.0*Burst.At[0],2.0*Burst.At[2],2.0*Burst.Floor)
            +FVector(Burst.Wind[0],Burst.Wind[1],0.0)*(34.0*Time*Time);
        for (int32 I=0;I<8;I+=Stride)
        {
            const int32 Jet=I/2;
            const bool bHead=I%2==0;
            const double A=Dice(Burst.Seed,Jet,13);
            const double B=Dice(Burst.Seed,I,14);
            const double Turn=2.39996*Jet+Tau*Burst.Seed+.5*A;
            const FVector Out=(FVector(FMath::Cos(Turn),FMath::Sin(Turn),0.0)+Push*.6).GetSafeNormal();
            if (!Holds(Burst,FMath::Atan2(Out.Y,Out.X))) continue;
            FPuff Puff;
            Puff.Part=.5;
            Puff.Settled=Calming(Burst.Age);
            Puff.Half=Reach*(bHead ? .15 : .11)*(.5+.9*Open+.2*B)*(.75+.25*Dusty);
            Puff.At=Foot+Out*(Reach*(.45+(.6+.65*A)*Surge(Time,5.2,A))*(bHead ? 1.0 : .7))+FVector(0.0,0.0,Puff.Half*(.45+.3*Time));
            Puff.Tone=FVector2D(Soot+.12*B,0.0);
            Puff.Flow=FVector2D(3.0*A-1.5,3.0*B-1.5-.3*Time);
            // Ground dust lies right on the true radius, so it starts as a few torn wisps.
            const double Held=1.0-Curtain(Burst.Age);
            Puff.Drift=FVector2D(3.0*B-1.5+.7*Time,FMath::Max(.8*Gone,.45*Held));
            Release(Lens,Puffs,Puff,Burst.Dust,.62*Dusty*Smooth(0.0,.07,Time)*(1.0-Gone*Gone)*(1.0-.7*Held));
        }
    }

    static void Cinders(const FBurst& Burst,const FLens& Lens,const FMatter& Matter,FBatch& Batch)
    {
        const double Reach=2.0*Burst.Reach;
        const double Age=Burst.Age;
        const double Start=ShellSpan(Reach);
        const double End=.92*Burst.Life;
        const double Glowing=FireShare(Burst)*Matter.Smoulder;
        if (Lens.bLow || OnWater(Burst) || IsPellet(Burst) || Glowing<.02 || Age<=Start || Age>=End) return;
        const bool bAir=Burst.Ground<.5f;
        const int32 Count=(Matter.bTimber && !bAir) ? 11 : 8;
        const FVector Root=bAir ? Place(Burst.At)+FVector(0.0,0.0,.35*Reach)
            : FVector(2.0*Burst.At[0],2.0*Burst.At[2],2.0*Burst.Floor);
        for (int32 I=0;I<Count;++I)
        {
            const double A=Dice(Burst.Seed,I,17);
            const double B=Dice(Burst.Seed,I,18);
            const double D=Dice(Burst.Seed,I,19);
            const double Birth=Start+.6*(End-Start)*(I+B)/Count;
            const double Time=Age-Birth;
            const double T=Time/FMath::Min(.45+.65*A,End-Birth);
            if (T<=0.0 || T>=1.0) continue;
            const double Turn=2.39996*I+Tau*Burst.Seed;
            const FVector Out(FMath::Cos(Turn),FMath::Sin(Turn),0.0);
            const double Sway=.07*FMath::Sin((2.5+2.0*A)*Time+Tau*D);
            const double Lift=bAir ? -(.3+.3*A)*Time : .06+(.55+.5*A)*(1.0-FMath::Exp(-1.5*Time));
            const FVector At=Root+Out*(Reach*(.12+.3*D+Sway))+FVector(0.0,0.0,Reach*Lift)
                +FVector(Burst.Wind[0],Burst.Wind[1],0.0)*(34.0*Time*Time);
            const double Depth=FVector::DotProduct(At-Lens.Eye,Lens.Ahead);
            const double Twinkle=.8+.2*FMath::Sin((6.0+5.0*B)*Time+Tau*A);
            const double Alpha=.9*Glowing*Twinkle*(Lens.bCalm ? .45 : 1.0)*Smooth(0.0,.14,T)*(1.0-Smooth(.45,1.0,T))*Smooth(12.0,70.0,Depth);
            if (Alpha<.02) continue;
            const double Size=FMath::Clamp(.016*Reach,1.2,2.8)*(.7+.6*D)*(1.0-.45*T)*(1.0+.5*Smooth(700.0,2400.0,Depth));
            const FVector X=Lens.Right*Size;
            const FVector Y=Lens.Up*(1.4*Size);
            float Hue[3];
            Ember(Burst.Hue,1.0-.8*T,Hue);
            const FColor Colour=Tinted(Hue,.45*(1.0-T)*(1.0-T),Alpha);
            const FVector2D Tone(1.5,.7*(1.0-T));
            Batch.Add(At-X-Y,Colour,FVector2D(0.0,0.0),Tone);
            Batch.Add(At+X-Y,Colour,FVector2D(1.0,0.0),Tone);
            Batch.Add(At+X+Y,Colour,FVector2D(1.0,1.0),Tone);
            Batch.Add(At-X+Y,Colour,FVector2D(0.0,1.0),Tone);
        }
    }

    static float Glow(const FBurst& Burst,float Size,bool bLow)
    {
        const bool bPellet=IsPellet(Burst);
        // The light has to carry the hit until the smoke closes. A pellet is so small that it needs
        // the slower decay for that. The knee takes the glare out of the largest charges.
        const float Raw=(bPellet ? 820.f : 1250.f)*Size*FMath::Exp((bPellet ? -5.5f : -8.f)*Burst.Age/Size);
        const float Blast=Raw/(1.f+Raw/5200.f);
        // On Low a burst ends while the flash of a large blast is still bright. Without a fade of
        // its own the shared light would drop from there to nothing within one frame.
        if (bLow) return Blast*(1.f-static_cast<float>(Smooth(.6*Burst.Life,.95*Burst.Life,Burst.Age)));
        if (bPellet || Burst.Ground<.5f || OnWater(Burst)) return Blast;
        const float Left=1.f-static_cast<float>(Smooth(.35*Burst.Life,.9*Burst.Life,Burst.Age));
        const float Fire=static_cast<float>(FireShare(Burst));
        return FMath::Max(Blast,75.f*Fire*Size*Left*FMath::Exp(-1.6f*Burst.Age));
    }
    static float Waver(const FBurst& Burst)
    {
        const double Phase=Tau*Burst.Seed;
        return static_cast<float>(.9+.06*FMath::Sin(7.0*Burst.Age+Phase)+.04*FMath::Sin(11.3*Burst.Age+2.3*Phase));
    }

    // Blasts in quick succession share their brightness: each later one starts dimmer, so a volley
    // glows on instead of strobing. The share only recovers more slowly than the flash fades.
    static double Repeat(const TArray<FBurst>& Bursts,const FBurst& Burst)
    {
        double Older=0.0;
        for (const FBurst& Other:Bursts)
        {
            if (Other.Age>Burst.Age+.001f) Older+=1.0-Smooth(.3,.7,Other.Age);
        }
        return 1.0/(1.0+.6*Older);
    }

    // Blows and bullets send no burst. But every cat carries the time since it was last hurt,
    // so a hit can be read back from the flight: run the launch in reverse and it ends at the
    // point of contact. Like the bursts this needs no memory between frames.
    enum class ETouch : uint8 { Tap,Slam,Gust,Pellet,Pierce,Frost };
    struct FStrike
    {
        const TCHAR* Weapon;
        ETouch Kind;
        double Range;
        double Span;
    };
    // Simulation units and seconds. The ranges are generous because they only tell a blow from
    // a later fall, never whether it hits. A range of zero marks a bullet.
    constexpr FStrike Strikes[]=
    {
        {TEXT("pawSwipe"),ETouch::Tap,60.0,.2},
        {TEXT("slugger"),ETouch::Slam,80.0,.46},
        {TEXT("blowDryer"),ETouch::Gust,220.0,.36},
        {TEXT("alleySMG"),ETouch::Pellet,0.0,.11},
        {TEXT("sniper"),ETouch::Pierce,0.0,.28},
        {TEXT("iceCannon"),ETouch::Frost,0.0,.55}
    };
    // Gravity of the simulation in Unreal units.
    constexpr double CatPull=960.0;
    struct FTouch
    {
        FVector At=FVector::ZeroVector;
        FVector Way=FVector::ForwardVector;
        FVector Origin=FVector::ZeroVector;
        FVector Launch=FVector::ZeroVector;
        double Fall=0.0;
        double Age=0.0;
        double Span=1.0;
        double Force=1.0;
        double Seed=0.0;
        ETouch Kind=ETouch::Tap;
    };
    // Where the cat is a given time after the hit.
    static FVector Carry(const FTouch& Touch,double Time)
    {
        return Touch.Origin+Touch.Launch*Time-FVector(0.0,0.0,.5*Touch.Fall*Time*Time);
    }

    static void Retrace(const FJsonObject& Frame,const TArray<FBurst>& Bursts,double Pull,TArray<FTouch>& Touches)
    {
        const TSharedPtr<FJsonObject>* Turn=nullptr;
        const TArray<TSharedPtr<FJsonValue>>* Cats=nullptr;
        FString Weapon;
        double Striker=-1.0;
        if (!Frame.TryGetObjectField(TEXT("turn"),Turn) || !Turn || !Turn->IsValid()
            || !(*Turn)->TryGetStringField(TEXT("weapon"),Weapon) || !(*Turn)->TryGetNumberField(TEXT("catId"),Striker)
            || !Frame.TryGetArrayField(TEXT("cats"),Cats) || !Cats) return;
        const FStrike* Strike=nullptr;
        for (const FStrike& Entry:Strikes) if (Weapon==Entry.Weapon) Strike=&Entry;
        if (!Strike) return;
        const int32 Active=FMath::RoundToInt32(Striker);
        TArray<const FJsonObject*,TInlineAllocator<16>> Victims;
        const FJsonObject* Attacker=nullptr;
        for (const TSharedPtr<FJsonValue>& Value:*Cats)
        {
            const TSharedPtr<FJsonObject>* Cat=nullptr;
            if (!Value.IsValid() || !Value->TryGetObject(Cat) || !Cat || !Cat->IsValid()) continue;
            if (FMath::RoundToInt32(Number(**Cat,TEXT("id"),-2.0))==Active) Attacker=Cat->Get();
            else Victims.Add(Cat->Get());
        }
        if (!Attacker) return;
        const bool bBullet=Strike->Range<=0.0;
        const FVector Home=Triple(*Attacker,TEXT("x"),TEXT("y"),TEXT("z"));
        for (const FJsonObject* Victim:Victims)
        {
            const double Age=Number(*Victim,TEXT("hurtT"),99.0);
            if (Age<=0.0 || Age>=Strike->Span) continue;
            // Every one of these hits lifts the cat. A hurt cat on its feet has just landed.
            // Only the nudge may be too weak to leave the ground.
            bool bGrounded=true;
            Victim->TryGetBoolField(TEXT("grounded"),bGrounded);
            if (bGrounded && Strike->Kind!=ETouch::Tap) continue;
            const FVector Speed=bGrounded ? FVector::ZeroVector : Triple(*Victim,TEXT("vx"),TEXT("vy"),TEXT("vz"));
            FTouch Touch;
            Touch.Kind=Strike->Kind;
            Touch.Span=Strike->Span;
            Touch.Age=Age;
            Touch.Fall=bGrounded ? 0.0 : CatPull*Pull;
            Touch.Launch=Speed+FVector(0.0,0.0,Touch.Fall*Age);
            Touch.Origin=Triple(*Victim,TEXT("x"),TEXT("y"),TEXT("z"))-Touch.Launch*Age+FVector(0.0,0.0,.5*Touch.Fall*Age*Age);
            // The attacker may already be walking away, so the limit grows with time.
            FVector Toward=Touch.Origin-Home;
            if (!bBullet && Toward.Size()>2.0*Strike->Range+260.0*Age) continue;
            // A mine or crate that goes off beside the fight brings a burst of its own.
            const bool bBlast=Bursts.ContainsByPredicate([&Touch](const FBurst& Burst)
            {
                return FMath::Abs(Burst.Age-Touch.Age)<.05 && FVector::Dist(Place(Burst.At),Touch.Origin)<2.0*Burst.Reach+40.0;
            });
            if (bBlast) continue;
            if (!bBullet) Toward.Z=0.0;
            const FVector Flat(Touch.Launch.X,Touch.Launch.Y,0.0);
            Touch.Way=(!bBullet && Flat.Size()>40.0 ? Flat : Toward).GetSafeNormal(UE_SMALL_NUMBER,FVector::ForwardVector);
            // Flying back towards the attacker means that a wall has already turned the cat.
            if (FVector::DotProduct(Touch.Way,Toward)<0.0) continue;
            Touch.At=Touch.Origin-Touch.Way*16.0;
            if (Touch.Kind==ETouch::Slam) Touch.Force=.4+.6*Smooth(400.0,1100.0,Touch.Launch.Size());
            Touch.Seed=FMath::Frac(.37+.618034*Number(*Victim,TEXT("id")));
            Touches.Add(Touch);
            if (Touches.Num()>=MaxTouches) return;
        }
    }

    // Only the full swing is heavy enough to light up its surroundings.
    static float Flare(const FTouch& Touch)
    {
        return Touch.Kind==ETouch::Slam ? static_cast<float>(420.0*Touch.Force*FMath::Exp(-18.0*Touch.Age)) : 0.f;
    }

    // Size, light and duration follow the shove behind each hit. The paw gets three small ticks,
    // the bat a crack with a pressure dish, and everything else sits in between.
    static void Impact(const FTouch& Touch,const FLens& Lens,const FMatter& Matter,FBatch& Batch,TArray<FPuff>* Puffs)
    {
        const double T=Touch.Age/Touch.Span;
        const double Left=1.0-T;
        const double Open=T*(2.0-T);
        const double Depth=FVector::DotProduct(Touch.At-Lens.Eye,Lens.Ahead);
        const double Clear=Smooth(16.0,80.0,Depth)*(Lens.bCalm ? .5 : 1.0);
        if (Left<=0.0 || Clear<.02) return;
        // A little larger from afar, so a hit across the map still reads.
        const double Big=1.0+.5*Smooth(600.0,2200.0,Depth);
        switch (Touch.Kind)
        {
        case ETouch::Tap:
        {
            const FLinearColor Cream(1.f,.93f,.8f);
            const float Raw[3]={Cream.R,Cream.G,Cream.B};
            const FColor Colour=Tinted(Raw,.2,.8*Clear*FMath::Min(1.0,2.0*Left));
            for (int32 I=-1;I<=1;++I)
            {
                const FVector Run=Lens.Up*FMath::Cos(.62*I)+Lens.Right*FMath::Sin(.62*I);
                const FVector Root=Touch.At+Run*((13.0+6.0*Open)*Big);
                const double Length=(I==0 ? 9.0 : 6.5)*(.35+.65*Left)*Big;
                const FVector Side=FVector::CrossProduct(Run,Lens.Ahead)*(1.2*Big);
                Facet(Batch,Root,Root+Run*(.6*Length)+Side,Root+Run*Length,Root+Run*(.6*Length)-Side,Colour,FVector2D(1.2,.15*Left));
            }
            if (!Lens.bLow) Collar(Batch,Touch.At,Touch.Way,(5.0+12.0*Open)*Big,2.0*Left*Big,Touch.Seed,14,Cream,.2,.3*Clear*Left,0.0);
            break;
        }
        case ETouch::Slam:
        {
            // Warm felt instead of gold, which belongs to the yellow team.
            const FLinearColor Felt(1.f,.74f,.58f);
            const double Size=(20.0+26.0*Touch.Force)*Big;
            const double Thin=1.0-Touch.Age/.1;
            if (Thin>0.0)
            {
                Prongs(Batch,Lens,Touch.At,Touch.Seed,Lens.bLow ? 4 : 7,Size*(.6-.45*Thin),1.25*Size,.13*Size*Thin,Felt,.2*Thin,.85*Clear,.55*Thin);
                if (!Lens.bLow) Prongs(Batch,Lens,Touch.At,Touch.Seed,7,Size*(.6-.45*Thin),.8*Size,.055*Size*Thin,Felt,.6*Thin,.85*Clear,.7*Thin);
            }
            // The pressure dish leaves along the swing, a softer one follows a full charge.
            const int32 Dishes=!Lens.bLow && Touch.Force>.7 ? 2 : 1;
            for (int32 I=0;I<Dishes;++I)
            {
                const double Wave=(Touch.Age-.07*I)/(.26+.08*I);
                if (Wave<=0.0 || Wave>=1.0) continue;
                const double Ease=Wave*(2.0-Wave);
                const double Fade=(1.0-Wave)*(1.0-Wave)*(I==0 ? .7 : .4);
                Collar(Batch,Touch.At+Touch.Way*(.9*Size*Ease),Touch.Way,Size*(.4+(1.5-.35*I)*Ease),Size*(.26-.2*Wave),
                    Touch.Seed+.4*I,Lens.bLow ? 12 : 28,Felt,.4,Clear*Fade,.8*Fade);
            }
            // Short streaks follow the cat along its real path.
            FVector X,Y;
            Square(Touch.Way,X,Y);
            const int32 Lines=Lens.bLow ? 1 : 3;
            const int32 Steps=Lens.bLow ? 3 : 6;
            const double Tail=FMath::Min(Touch.Age,.16);
            TArray<FNode> Nodes;
            for (int32 Line=0;Line<Lines;++Line)
            {
                const FVector Offset=X*(9.0*(Line-.5*(Lines-1)))+Y*(Line==1 ? 6.0 : -2.0);
                Nodes.SetNum(Steps+1);
                for (int32 K=0;K<=Steps;++K)
                {
                    const double Back=static_cast<double>(K)/Steps;
                    FNode& Node=Nodes[K];
                    Node.At=Carry(Touch,Touch.Age-Tail*Back)+Offset-Touch.Way*8.0;
                    const double Near=Smooth(16.0,80.0,FVector::DotProduct(Node.At-Lens.Eye,Lens.Ahead));
                    const float Raw[3]={Felt.R,Felt.G,Felt.B};
                    // The streaks trail behind the cat and never run across it.
                    const double Behind=FMath::Min(1.0,3.0*Back);
                    Node.Half=(1.6+2.6*Touch.Force)*(K==0 ? .4 : 1.0-.85*Back)*Big;
                    Node.Colour=Tinted(Raw,.4*(1.0-Back),.65*Touch.Force*Left*(1.0-Back)*Behind*Near*(Lens.bCalm ? .5 : 1.0));
                    Node.Tone=FVector2D(1.3,.3*(1.0-Back)*Left);
                }
                Ribbon(Batch,Nodes,Lens.Eye);
            }
            if (!Puffs) break;
            const FLinearColor Grit=FLinearColor(.6f,.53f,.44f)*(1.f-Matter.Dye)+Matter.Tint*Matter.Dye;
            const float Soil[3]={Grit.R,Grit.G,Grit.B};
            const double Spill=1.0-FMath::Exp(-6.0*Touch.Age);
            for (int32 I=0;I<5;++I)
            {
                const double A=Dice(Touch.Seed,I,32);
                const double B=Dice(Touch.Seed,I,33);
                const double Fan=.5*(I-2)+.3*(A-.5);
                FPuff Puff;
                Puff.Part=.5;
                Puff.Half=(6.0+7.0*Spill+4.0*B)*(.6+.5*Touch.Force);
                Puff.At=Touch.Origin+(Touch.Way*FMath::Cos(Fan)+X*FMath::Sin(Fan))*((12.0+36.0*A)*Spill*Touch.Force)
                    +FVector(0.0,0.0,.4*Puff.Half-16.0);
                Puff.Tone=FVector2D(.42+.1*B,0.0);
                Puff.Flow=FVector2D(3.0*A-1.5,3.0*B-1.5-.3*Touch.Age);
                Puff.Drift=FVector2D(3.0*B-1.5+.7*Touch.Age,.7*Smooth(.3,1.0,T));
                Release(Lens,*Puffs,Puff,Soil,.55*Matter.Dusty*Touch.Force*Smooth(0.0,.05,Touch.Age)*Left);
            }
            break;
        }
        case ETouch::Gust:
        {
            // Wide and soft: air bends around the cat instead of cracking against it.
            const FLinearColor Breath(.82f,.95f,1.f);
            const float Raw[3]={Breath.R,Breath.G,Breath.B};
            const double Wide=(18.0+40.0*Open)*Big;
            Collar(Batch,Touch.At+Touch.Way*(46.0*Open),Touch.Way,Wide,(2.0+8.0*Left)*Big,Touch.Seed,Lens.bLow ? 10 : 24,Breath,.3,.34*Clear*Left,0.0);
            if (!Lens.bLow) Collar(Batch,Touch.At+Touch.Way*(46.0*Open-18.0),Touch.Way,.66*Wide,6.0*Left*Big,Touch.Seed+.5,18,Breath,.3,.22*Clear*Left,0.0);
            FVector X,Y;
            Square(Touch.Way,X,Y);
            const int32 Lines=Lens.bLow ? 2 : 5;
            TArray<FNode> Nodes;
            for (int32 Line=0;Line<Lines;++Line)
            {
                const double Turn=Tau*(Touch.Seed+(Line+.4*Dice(Touch.Seed,Line,37))/Lines);
                const FVector Out=X*FMath::Cos(Turn)+Y*FMath::Sin(Turn);
                const FVector Root=Touch.At+Out*((19.0+7.0*Dice(Touch.Seed,Line,38))*Big)+Touch.Way*(120.0*Open-34.0);
                Nodes.SetNum(3);
                for (int32 K=0;K<3;++K)
                {
                    FNode& Node=Nodes[K];
                    Node.At=Root-Touch.Way*(27.0*K)+Out*(K==1 ? 3.0 : 0.0);
                    Node.Half=(K==1 ? 1.6 : .3)*Big;
                    Node.Colour=Tinted(Raw,.3,.42*Clear*Left*(K==2 ? .2 : 1.0));
                    Node.Tone=FVector2D(1.1,0.0);
                }
                Ribbon(Batch,Nodes,Lens.Eye);
            }
            break;
        }
        case ETouch::Pellet:
        {
            // Ten of these follow each other, so each one is tiny and gone before the next.
            const FLinearColor Copper(1.f,.66f,.5f);
            Prongs(Batch,Lens,Touch.At,Touch.Seed,Lens.bLow ? 2 : 4,3.0*Big,14.0*Big,1.7*Left*Big,Copper,.45*Left,.8*Clear,.6*Left);
            break;
        }
        case ETouch::Pierce:
        {
            // One thin lance straight through, with a tight ring where it enters.
            const FLinearColor Steel(1.f,.93f,.74f);
            const float Raw[3]={Steel.R,Steel.G,Steel.B};
            const double Fade=Left*Left;
            const double Stops[4]={-70.0*Left,-12.0,14.0,40.0+90.0*Open};
            TArray<FNode> Nodes;
            Nodes.SetNum(4);
            for (int32 K=0;K<4;++K)
            {
                FNode& Node=Nodes[K];
                const bool bBody=K==1 || K==2;
                Node.At=Touch.At+Touch.Way*Stops[K];
                Node.Half=(bBody ? 2.4*Left : .25)*Big;
                Node.Colour=Tinted(Raw,.6*Left,(bBody ? .9 : .15)*Clear*Fade);
                Node.Tone=FVector2D(1.6,.8*Fade);
            }
            Ribbon(Batch,Nodes,Lens.Eye);
            Collar(Batch,Touch.At,Touch.Way,(5.0+27.0*Open)*Big,5.0*Left*Big,Touch.Seed,Lens.bLow ? 10 : 18,Steel,.4,.6*Clear*Fade,.5*Fade);
            if (T<.4) Prongs(Batch,Lens,Touch.At,Touch.Seed,Lens.bLow ? 3 : 5,4.0*Big,20.0*Big,1.6*(1.0-T/.4)*Big,Steel,.5,.85*Clear,.7*Left);
            break;
        }
        case ETouch::Frost:
        {
            // Needles grow out of the coat, stay with the cat for a moment and shrink again.
            const FLinearColor Ice(.61f,.93f,1.f);
            const float Raw[3]={Ice.R,Ice.G,Ice.B};
            const FVector Body=Carry(Touch,Touch.Age);
            const double Grown=Smooth(0.0,.09,Touch.Age)*(1.0-Smooth(.65,1.0,T));
            const int32 Needles=Lens.bLow ? 4 : 9;
            for (int32 I=0;I<Needles;++I)
            {
                const double A=Dice(Touch.Seed,I,34);
                const double B=Dice(Touch.Seed,I,35);
                const double Turn=2.39996*I+Tau*Touch.Seed;
                const double High=1.5*Dice(Touch.Seed,I,36)-.5;
                const double Flat=FMath::Sqrt(FMath::Max(0.0,1.0-High*High));
                const FVector Run(FMath::Cos(Turn)*Flat,FMath::Sin(Turn)*Flat,High);
                const FVector Root=Body+Run*11.0;
                const double Length=(9.0+13.0*A)*Grown*Big;
                const FVector Waist=Root+Run*(.35*Length);
                const FVector Side=FVector::CrossProduct(Run,Lens.Ahead).GetSafeNormal()*((1.8+1.2*B)*Grown*Big);
                Facet(Batch,Root,Waist+Side,Root+Run*Length,Waist-Side,Tinted(Raw,.3+.45*B,.85*Clear),FVector2D(1.2,.2+.35*Left));
            }
            const double Wave=2.0*T;
            if (Wave<1.0)
            {
                Collar(Batch,Touch.At,Touch.Way,(9.0+26.0*Wave*(2.0-Wave))*Big,(1.5+4.5*(1.0-Wave))*Big,Touch.Seed,
                    Lens.bLow ? 10 : 20,Ice,.45,.5*Clear*(1.0-Wave)*(1.0-Wave),.3*(1.0-Wave));
            }
            if (!Puffs) break;
            for (int32 I=0;I<3;++I)
            {
                const double A=Dice(Touch.Seed,I,39);
                const double B=Dice(Touch.Seed,I,40);
                const double Turn=Tau*(Touch.Seed+I/3.0);
                FPuff Puff;
                Puff.Part=.6;
                Puff.Half=9.0+12.0*Open+5.0*A;
                Puff.At=Body+FVector(FMath::Cos(Turn),FMath::Sin(Turn),0.0)*(8.0+14.0*Open)-FVector(0.0,0.0,4.0+10.0*Open);
                Puff.Tone=FVector2D(.62+.1*B,0.0);
                Puff.Flow=FVector2D(3.0*A-1.5,3.0*B-1.5);
                Puff.Drift=FVector2D(3.0*B-1.5+.5*Touch.Age,.7*Smooth(.3,1.0,T));
                Release(Lens,*Puffs,Puff,Raw,.36*Smooth(0.0,.08,Touch.Age)*Left);
            }
            break;
        }
        }
    }

    static void Emit(TArray<FPuff>& Puffs,const FLens& Lens,FBatch& Batch)
    {
        // Half the width of a puff in noise space, about three lobes across.
        constexpr double Span=1.55;
        const FVector2D Corners[4]={FVector2D(-1.0,-1.0),FVector2D(1.0,-1.0),FVector2D(1.0,1.0),FVector2D(-1.0,1.0)};
        Puffs.Sort([](const FPuff& Left,const FPuff& Right){return Left.Depth>Right.Depth;});
        for (const FPuff& Puff:Puffs)
        {
            for (const FVector2D& Corner:Corners)
            {
                const FVector Point=Puff.At+Lens.Right*(Corner.X*Puff.Half)+Lens.Up*(Corner.Y*Puff.Half);
                Batch.Add(Point,Puff.Colour,FVector2D(.5+.5*Corner.X,.5+.5*Corner.Y),Puff.Tone);
                Batch.Flow.Add(Puff.Flow+Corner*Span);
                Batch.Drift.Add(Puff.Drift);
            }
        }
    }

    // Reuse the section while the padded vertex count stays the same.
    static void Upload(UProceduralMeshComponent& Model,FBatch& Batch,int32 MinQuads)
    {
        const int32 Used=Batch.Points.Num();
        const FProcMeshSection* Old=Model.GetProcMeshSection(0);
        const int32 Previous=Old ? Old->ProcVertexBuffer.Num() : 0;
        Model.SetVisibility(Used>0);
        if (Used==0)
        {
            // An idle moment is the cheapest time to hand back a large buffer.
            if (Previous>4*MinQuads) Model.ClearAllMeshSections();
            return;
        }
        const uint32 Quads=static_cast<uint32>(FMath::Max(Used/4,MinQuads));
        const int32 Count=FMath::Max(Previous,4*static_cast<int32>(FMath::RoundUpToPowerOfTwo(Quads)));
        // Spare quads collapse onto a live vertex, which also keeps the bounds tight.
        const FVector Rest=Batch.Points[0];
        Batch.Points.Reserve(Count);
        while (Batch.Points.Num()<Count) Batch.Points.Add(Rest);
        Batch.Colours.SetNumZeroed(Count);
        Batch.Face.SetNumZeroed(Count);
        Batch.Tone.SetNumZeroed(Count);
        if (!Batch.Flow.IsEmpty())
        {
            Batch.Flow.SetNumZeroed(Count);
            Batch.Drift.SetNumZeroed(Count);
        }
        if (Previous==Count)
        {
            Model.UpdateMeshSection(0,Batch.Points,{},Batch.Face,Batch.Tone,Batch.Flow,Batch.Drift,Batch.Colours,{});
            return;
        }
        TArray<int32> Order;
        Order.Reserve(Count/4*6);
        for (int32 J=0;J<Count;J+=4) Order.Append({J,J+1,J+2,J,J+2,J+3});
        Model.CreateMeshSection(0,Batch.Points,Order,{},Batch.Face,Batch.Tone,Batch.Flow,Batch.Drift,Batch.Colours,{},false);
    }
}

#if WITH_DEV_AUTOMATION_TESTS
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawPyroAftermathTest,"Clawtillery.Pyro.Aftermath",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::EngineFilter)

bool FClawPyroAftermathTest::RunTest(const FString& Parameters)
{
    ClawPyro::FBurst Burst{};
    Burst.Reach=45.f;
    Burst.Hue[0]=1.f;
    Burst.Hue[1]=.6f;
    Burst.Hue[2]=.2f;
    Burst.Life=2.f;
    Burst.Seed=.37f;
    Burst.Ground=15.f;
    ClawPyro::FLens Lens;
    Lens.Eye=FVector(-600.0,0.0,60.0);
    Lens.Ahead=FVector::ForwardVector;
    Lens.Right=FVector::RightVector;
    Lens.Up=FVector::UpVector;
    ClawPyro::FMatter Matter;
    Matter.bTimber=true;
    const auto Build=[&](float Age,bool bLow)
    {
        Burst.Age=Age;
        Lens.bLow=bLow;
        ClawPyro::FBatch Batch;
        ClawPyro::Cinders(Burst,Lens,Matter,Batch);
        return Batch;
    };

    const float Shell=static_cast<float>(ClawPyro::ShellSpan(2.0*Burst.Reach));
    int32 Seen=0;
    int32 Most=0;
    int32 Early=0;
    int32 Low=0;
    bool bSame=true;
    for (int32 Step=0;Step<=120;++Step)
    {
        const float Age=Step/60.f;
        const ClawPyro::FBatch One=Build(Age,false);
        const ClawPyro::FBatch Two=Build(Age,false);
        const int32 Quads=One.Points.Num()/4;
        bSame=bSame && One.Points==Two.Points && One.Colours==Two.Colours;
        Seen+=Quads;
        Most=FMath::Max(Most,Quads);
        if (Age<=Shell) Early+=Quads;
        Low+=Build(Age,true).Points.Num();
    }
    TestTrue(TEXT("A repeated frame gives the same cinders"),bSame);
    TestTrue(TEXT("Cinders appear in the aftermath"),Seen>0);
    TestTrue(TEXT("Cinders stay within eleven quads"),Most<=11);
    TestEqual(TEXT("Cinders wait for the pressure shell"),Early,0);
    TestEqual(TEXT("Low quality adds no cinders"),Low,0);
    TestEqual(TEXT("Cinders end before the burst does"),Build(Burst.Life,false).Points.Num(),0);
    Burst.Ground=16.f;
    TestEqual(TEXT("Open water does not smoulder"),Build(.9f,false).Points.Num(),0);
    Burst.Ground=15.f;

    for (const float Size:{.5f,1.f,1.8f})
    {
        for (int32 Variant=0;Variant<8;++Variant)
        {
            Burst.Seed=.125f*Variant;
            float Previous=TNumericLimits<float>::Max();
            bool bFalling=true;
            for (int32 Step=0;Step<=240;++Step)
            {
                Burst.Age=Step/120.f;
                const float Shown=ClawPyro::Glow(Burst,Size,false)*ClawPyro::Waver(Burst);
                bFalling=bFalling && Shown<=Previous+.001f;
                Previous=Shown;
            }
            TestTrue(TEXT("The flash never brightens again"),bFalling);
            TestTrue(TEXT("The glow is out when the burst ends"),Previous<1.f);
        }
    }

    int32 MostPuffs=0;
    int32 LastPuffs=0;
    bool bSteady=true;
    for (int32 Step=0;Step<=120;++Step)
    {
        Burst.Age=Step/60.f;
        TArray<ClawPyro::FPuff> One,Two;
        ClawPyro::Fingers(Burst,Lens,One);
        ClawPyro::Fingers(Burst,Lens,Two);
        bSteady=bSteady && One.Num()==Two.Num();
        for (int32 J=0;bSteady && J<One.Num();++J)
        {
            bSteady=One[J].At==Two[J].At && One[J].Colour==Two[J].Colour;
        }
        LastPuffs=One.Num();
        MostPuffs=FMath::Max(MostPuffs,LastPuffs);
    }
    TestTrue(TEXT("A repeated frame gives the same smoke fingers"),bSteady);
    TestTrue(TEXT("Smoke fingers appear and stay within sixteen puffs"),MostPuffs>0 && MostPuffs<=16);
    TestEqual(TEXT("Smoke fingers end before the burst does"),LastPuffs,0);

    const double Peak=ClawPyro::Surge(.5,5.2,.5);
    const double Rest=ClawPyro::Surge(1.1,5.2,.5);
    TestTrue(TEXT("Ground dust recoils after the push"),Rest<Peak-.05);
    TestTrue(TEXT("Recoiling dust stays clear of the impact"),Rest>.6);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawPyroContactTest,"Clawtillery.Pyro.Contact",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::EngineFilter)

bool FClawPyroContactTest::RunTest(const FString& Parameters)
{
    ClawPyro::FLens Lens;
    Lens.Eye=FVector(-300.0,0.0,140.0);
    Lens.Ahead=FVector::ForwardVector;
    Lens.Right=FVector::RightVector;
    Lens.Up=FVector::UpVector;
    ClawPyro::FMatter Matter;
    const TArray<ClawPyro::FBurst> Calm;
    // The attacker stands at the origin. The other cat started Gap units ahead and has been
    // in the air for Age seconds, all in simulation units.
    const auto Stage=[](const TCHAR* Weapon,double Age,double Speed,double Gap,bool bGrounded)
    {
        const auto MakeCat=[](double Id,double X,double Y,double VX,double VY,double Hurt,bool bFeet)
        {
            const TSharedRef<FJsonObject> Cat=MakeShared<FJsonObject>();
            Cat->SetNumberField(TEXT("id"),Id);
            Cat->SetNumberField(TEXT("x"),X);
            Cat->SetNumberField(TEXT("y"),Y);
            Cat->SetNumberField(TEXT("z"),0.0);
            Cat->SetNumberField(TEXT("vx"),VX);
            Cat->SetNumberField(TEXT("vy"),VY);
            Cat->SetNumberField(TEXT("vz"),0.0);
            Cat->SetNumberField(TEXT("hurtT"),Hurt);
            Cat->SetBoolField(TEXT("grounded"),bFeet);
            return MakeShared<FJsonValueObject>(Cat);
        };
        const TSharedRef<FJsonObject> Turn=MakeShared<FJsonObject>();
        Turn->SetStringField(TEXT("weapon"),Weapon);
        Turn->SetNumberField(TEXT("catId"),0.0);
        TArray<TSharedPtr<FJsonValue>> Cats;
        Cats.Add(MakeCat(0.0,0.0,60.0,0.0,0.0,99.0,true));
        Cats.Add(MakeCat(1.0,Gap+Speed*Age,60.0+120.0*Age-240.0*Age*Age,Speed,120.0-480.0*Age,Age,bGrounded));
        const TSharedRef<FJsonObject> Frame=MakeShared<FJsonObject>();
        Frame->SetObjectField(TEXT("turn"),Turn);
        Frame->SetArrayField(TEXT("cats"),Cats);
        return Frame;
    };
    const auto Find=[&](const TCHAR* Weapon,double Age,double Speed,double Gap=22.0,bool bGrounded=false)
    {
        TArray<ClawPyro::FTouch> Touches;
        ClawPyro::Retrace(*Stage(Weapon,Age,Speed,Gap,bGrounded),Calm,1.0,Touches);
        return Touches;
    };
    // Quads and widest distance from the contact point over the life of one hit.
    const auto Weigh=[&](const TCHAR* Weapon,double Speed,bool bLow)
    {
        Lens.bLow=bLow;
        int32 Quads=0;
        double Widest=0.0;
        for (int32 Tick=1;Tick<=36;++Tick)
        {
            for (const ClawPyro::FTouch& Touch:Find(Weapon,Tick/60.0,Speed))
            {
                ClawPyro::FBatch Batch;
                ClawPyro::Impact(Touch,Lens,Matter,Batch,nullptr);
                Quads=FMath::Max(Quads,Batch.Points.Num()/4);
                for (const FVector& Point:Batch.Points) Widest=FMath::Max(Widest,FVector::Dist(Point,Touch.At));
            }
        }
        return TPair<int32,double>(Quads,Widest);
    };

    for (const double Age:{.02,.1,.3})
    {
        const TArray<ClawPyro::FTouch> Hits=Find(TEXT("slugger"),Age,300.0);
        if (!TestEqual(TEXT("A swing gives one contact"),Hits.Num(),1)) return false;
        TestTrue(TEXT("The flight leads back to the point of contact"),FVector::Dist(Hits[0].Origin,FVector(44.0,0.0,120.0))<.01);
        TestTrue(TEXT("The blow points away from the attacker"),Hits[0].Way.X>.999);
    }
    TestEqual(TEXT("A fall far from the attacker is no blow"),Find(TEXT("slugger"),.05,300.0,240.0).Num(),0);
    TestEqual(TEXT("A cat that has landed shows no blow"),Find(TEXT("slugger"),.05,0.0,22.0,true).Num(),0);
    TestEqual(TEXT("A flat nudge still shows"),Find(TEXT("pawSwipe"),.05,0.0,22.0,true).Num(),1);
    TestEqual(TEXT("Rockets leave the hit to their burst"),Find(TEXT("yarnRocket"),.05,300.0).Num(),0);
    TestEqual(TEXT("A nudge is over quickly"),Find(TEXT("pawSwipe"),.21,80.0).Num(),0);

    const TPair<int32,double> Nudge=Weigh(TEXT("pawSwipe"),80.0,false);
    const TPair<int32,double> Swing=Weigh(TEXT("slugger"),420.0,false);
    TestTrue(TEXT("A nudge is visible"),Nudge.Key>0);
    TestTrue(TEXT("The bat outweighs the paw"),Swing.Key>2*Nudge.Key && Swing.Value>2.0*Nudge.Value);
    for (const ClawPyro::FStrike& Strike:ClawPyro::Strikes)
    {
        const int32 Full=Weigh(Strike.Weapon,300.0,false).Key;
        const int32 Slim=Weigh(Strike.Weapon,300.0,true).Key;
        TestTrue(TEXT("Every hit shows on Low with fewer quads"),Slim>0 && Slim<Full && Slim<=24);
    }
    TestEqual(TEXT("A nudge gives no light"),ClawPyro::Flare(Find(TEXT("pawSwipe"),.02,80.0)[0]),0.f);
    TestTrue(TEXT("A swing gives light"),ClawPyro::Flare(Find(TEXT("slugger"),.02,420.0)[0])>50.f);

    ClawPyro::FBatch Crowded;
    Crowded.Limit=4*8;
    for (int32 I=0;I<20;++I) ClawPyro::Dot(Crowded,Lens,FVector::ZeroVector,1.0,FColor::White,FVector2D::ZeroVector);
    TestEqual(TEXT("A full batch drops whole quads"),Crowded.Points.Num(),4*8);
    TestEqual(TEXT("All vertex streams stop together"),Crowded.Tone.Num(),4*8);

    ClawPyro::FBurst Burst{};
    Burst.Hue[0]=1.f;
    Burst.Hue[1]=.6f;
    Burst.Hue[2]=.2f;
    Burst.Dust[0]=Burst.Dust[1]=Burst.Dust[2]=.8f;
    Burst.Life=1.8f;
    Burst.Seed=.37f;
    Burst.Age=.05f;
    Burst.At[1]=60.f;
    Burst.Floor=55.f;
    const auto Draw=[&](void (*Shape)(const ClawPyro::FBurst&,const ClawPyro::FLens&,ClawPyro::FBatch&))
    {
        ClawPyro::FBatch Batch;
        Shape(Burst,Lens,Batch);
        return Batch.Points.Num()/4;
    };
    Lens.bLow=false;
    Burst.Ground=15.f;
    Burst.Reach=15.f;
    TestEqual(TEXT("Claw shot leaves three scratches"),Draw(&ClawPyro::Rake),3);
    TestEqual(TEXT("Claw shot pushes no pressure wave"),Draw(&ClawPyro::Shock),0);
    Burst.Reach=48.f;
    TestEqual(TEXT("A rocket leaves no scratches"),Draw(&ClawPyro::Rake),0);
    TestTrue(TEXT("A rocket pushes a pressure wave"),Draw(&ClawPyro::Shock)>0);
    TestTrue(TEXT("Powder burns"),ClawPyro::FireShare(Burst)>.99);
    Burst.Hue[0]=.5f;
    Burst.Hue[1]=.86f;
    Burst.Hue[2]=1.f;
    TestTrue(TEXT("Frozen fish does not"),ClawPyro::FireShare(Burst)<.01);

    const auto Spray=[&](float Age,float Ground)
    {
        Burst.Age=Age;
        Burst.Ground=Ground;
        ClawPyro::FBatch Batch;
        ClawPyro::Geyser(Burst,Lens,Matter,Batch);
        return Batch.Points.Num();
    };
    TestTrue(TEXT("Open water throws up spray"),Spray(.3f,16.f)>0);
    TestEqual(TEXT("Dry ground does not"),Spray(.3f,15.f),0);
    TestEqual(TEXT("Foam ends with the burst"),Spray(Burst.Life,16.f),0);

    // Smoke gives way in front of a cat, but not behind it.
    const float Grey[3]={.5f,.5f,.5f};
    const auto Veil=[&](double Depth)
    {
        TArray<ClawPyro::FPuff> Puffs;
        ClawPyro::FPuff Puff;
        Puff.At=Lens.Eye+Lens.Ahead*Depth;
        Puff.Half=30.0;
        Puff.Part=.5;
        ClawPyro::Release(Lens,Puffs,Puff,Grey,.8);
        return Puffs.IsEmpty() ? 0 : static_cast<int32>(Puffs[0].Colour.A);
    };
    const int32 Before=Veil(200.0);
    const int32 Behind=Veil(400.0);
    Lens.Figures.Add(Lens.Eye+Lens.Ahead*300.0);
    TestTrue(TEXT("Smoke thins out in front of a cat"),Veil(200.0)<Before*2/3);
    TestEqual(TEXT("Smoke behind a cat stays"),Veil(400.0),Behind);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawPyroBlastReadTest,"Clawtillery.Pyro.BlastRead",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::EngineFilter)

bool FClawPyroBlastReadTest::RunTest(const FString& Parameters)
{
    // A hairball grenade on planks, seen from 420 units away at 30 degrees from above.
    const double Tip=UE_DOUBLE_PI/6.0;
    ClawPyro::FLens Lens;
    Lens.Ahead=FVector(FMath::Cos(Tip),0.0,-FMath::Sin(Tip));
    Lens.Right=FVector::RightVector;
    Lens.Up=FVector(FMath::Sin(Tip),0.0,FMath::Cos(Tip));
    Lens.Eye=FVector(0.0,0.0,60.0)-Lens.Ahead*420.0;
    ClawPyro::FMatter Matter;
    Matter.bTimber=true;
    ClawPyro::FBurst Burst{};
    Burst.At[1]=30.f;
    Burst.Reach=56.f;
    Burst.Hue[0]=1.f;
    Burst.Hue[1]=.155f;
    Burst.Hue[2]=.019f;
    Burst.Dust[0]=1.f;
    Burst.Dust[1]=.82f;
    Burst.Dust[2]=.58f;
    Burst.Seed=.37f;
    Burst.Floor=20.f;
    Burst.Ground=15.f;
    Burst.Life=2.35f;
    // Share of a point that is covered. Each layer fades evenly from its middle to its edge.
    // This does not use the falloff that the thinning itself works with.
    const auto Covered=[&Lens](const TArray<ClawPyro::FPuff>& Puffs,const TArray<ClawPyro::FMote>& Motes,const FVector& Point)
    {
        double Open=1.0;
        const auto Pass=[&](const FVector& At,double Half,double Alpha)
        {
            const double Range=FVector::DotProduct(Point-Lens.Eye,Lens.Ahead);
            const double Near=FVector::DotProduct(At-Lens.Eye,Lens.Ahead);
            if (Near<=0.0 || Near>=Range) return;
            const double Beside=(At-Lens.Eye-(Point-Lens.Eye)*(Near/Range)).Size();
            Open*=1.0-Alpha*FMath::Max(0.0,1.0-Beside/Half);
        };
        for (const ClawPyro::FPuff& Puff:Puffs) Pass(Puff.At,Puff.Half,Puff.Colour.A/255.0);
        for (const ClawPyro::FMote& Mote:Motes) Pass(ClawPyro::Place(Mote.At),2.0*Mote.Size,Mote.Alpha);
        return 1.0-Open;
    };
    const auto MakeMote=[](const FVector& At,float Size,float Alpha,const FLinearColor& Hue)
    {
        ClawPyro::FMote Mote{};
        Mote.At[0]=static_cast<float>(.5*At.X);
        Mote.At[1]=static_cast<float>(.5*At.Z);
        Mote.At[2]=static_cast<float>(.5*At.Y);
        Mote.Size=Size;
        Mote.Hue[0]=Hue.R;
        Mote.Hue[1]=Hue.G;
        Mote.Hue[2]=Hue.B;
        Mote.Alpha=Alpha;
        return Mote;
    };

    TestEqual(TEXT("The first 200 ms keep the flash"),ClawPyro::Calming(.2),0.0);
    TestTrue(TEXT("At tick 36 the cloud from tick 16 must give way"),ClawPyro::Calming(20.0/60.0)>.95);
    // Dust dots of the core, all on one sight line in front of a cat that was hit.
    const FLinearColor Ash(.32f,.26f,.33f);
    const FVector Victim=Lens.Eye+Lens.Ahead*500.0;
    const TArray<ClawPyro::FPuff> NoPuffs;
    const auto Stack=[&](int32 Count,float Alpha)
    {
        TArray<ClawPyro::FMote> Motes;
        for (int32 I=0;I<Count;++I) Motes.Add(MakeMote(Lens.Eye+Lens.Ahead*(300.0+50.0*I/Count),30.f,Alpha,Ash));
        return Motes;
    };
    const auto Clean=[&](TArray<ClawPyro::FMote>& Motes,const TArray<ClawPyro::FBurst>& Bursts)
    {
        TArray<ClawPyro::FPuff> Puffs;
        return ClawPyro::Unveil(Lens,Bursts,Puffs,Motes);
    };
    // Three blasts of six dots each must not cover more than one blast does.
    for (const int32 Count:{6,18})
    {
        TArray<ClawPyro::FMote> Motes=Stack(Count,.7f);
        TestTrue(TEXT("Old dust hides a cat before it is thinned"),Covered(NoPuffs,Motes,Victim)>.99);
        Lens.Marks.Reset();
        Lens.Marks.Add(ClawPyro::FMark{Victim,ClawPyro::CatVeil});
        TestTrue(TEXT("Old dust gives way without any burst"),Clean(Motes,{}));
        const double Rest=Covered(NoPuffs,Motes,Victim);
        TestTrue(TEXT("Dust covers at most a third of a hit cat"),Rest<=.305);
        TestTrue(TEXT("Dust stays visible"),Rest>=.25);
        TestEqual(TEXT("Thinning keeps every dot"),Motes.Num(),Count);
        Motes=Stack(Count,.7f);
        Lens.Marks.Reset();
        Clean(Motes,{});
        const double Bare=Covered(NoPuffs,Motes,Victim);
        TestTrue(TEXT("Ground behind old dust stays readable without a mark"),Bare<=.455 && Bare>=.4);
    }
    Lens.Marks.Add(ClawPyro::FMark{Victim,ClawPyro::CatVeil});
    {
        // Fresh dust and the flash of the core. The flash rests on the blast and may be pale.
        TArray<ClawPyro::FMote> Motes=Stack(6,.76f);
        Motes.Add(MakeMote(ClawPyro::Place(Burst.At),40.f,.6f,FLinearColor(.69f,.74f,.71f)));
        const TArray<ClawPyro::FMote> Fresh=Motes;
        Burst.Age=.07f;
        TestFalse(TEXT("The flash stays untouched"),Clean(Motes,{Burst}));
        Burst.Age=.6f;
        TestTrue(TEXT("Dust gives way by 0.6 seconds"),Clean(Motes,{Burst}));
        TestEqual(TEXT("A dot on the blast itself is no dust"),Motes.Last().Alpha,Fresh.Last().Alpha);
        Motes.Pop();
        TestTrue(TEXT("The cat can be read by 0.6 seconds"),Covered(NoPuffs,Motes,Victim)<=.305);
        // Foam, a glowing spark, the glow of a fuse and the signal smoke of a crate.
        TArray<ClawPyro::FMote> Others;
        Others.Add(MakeMote(Lens.Eye+Lens.Ahead*300.0,9.f,.4f,FLinearColor(.46f,.86f,1.f)));
        Others.Add(MakeMote(Lens.Eye+Lens.Ahead*310.0,3.f,.6f,FLinearColor(1.f,.9f,.52f)));
        Others.Add(MakeMote(Lens.Eye+Lens.Ahead*320.0,20.f,.08f,FLinearColor(1.f,.72f,.16f)));
        Others.Add(MakeMote(Lens.Eye+Lens.Ahead*330.0,15.f,.4f,FLinearColor(.25f,.67f,1.f)));
        TestFalse(TEXT("Foam, sparks, fuses and crate signals are no dust"),Clean(Others,{Burst}));
    }

    // The real smoke of both paths, with a hit cat on the far rim and the rims themselves.
    const auto Gather=[&](bool bLow)
    {
        Lens.bLow=bLow;
        Burst.Life=bLow ? .75f : 2.35f;
        TArray<ClawPyro::FPuff> Puffs;
        if (bLow) ClawPyro::Haze(Burst,Lens,Puffs);
        else
        {
            ClawPyro::Billow(Burst,Lens,Puffs);
            ClawPyro::Kick(Burst,Lens,Matter,Puffs);
            ClawPyro::Fingers(Burst,Lens,Puffs);
        }
        return Puffs;
    };
    Lens.Marks.Reset();
    Lens.Marks.Add(ClawPyro::FMark{FVector(2.2*Burst.Reach,0.0,66.0),ClawPyro::CatVeil});
    ClawPyro::Rims({Burst},Lens);
    TestEqual(TEXT("Every side with ground gives one rim"),Lens.Marks.Num(),5);
    for (const bool bLow:{true,false})
    {
        for (const float Age:{.07f,.2f,.36f,.6f,.72f,1.f})
        {
            if (bLow && Age>=.75f) continue;
            double Cat[2]={};
            double Rim[2]={};
            int32 Drawn=0;
            for (int32 Variant=0;Variant<8;++Variant)
            {
                Burst.Seed=.125f*Variant;
                Burst.Age=Age;
                const TArray<ClawPyro::FPuff> Before=Gather(bLow);
                TArray<ClawPyro::FPuff> After=Before;
                TArray<ClawPyro::FMote> Motes;
                ClawPyro::Unveil(Lens,{Burst},After,Motes);
                TArray<ClawPyro::FPuff> Again=Before;
                ClawPyro::Unveil(Lens,{Burst},Again,Motes);
                Drawn=FMath::Max(Drawn,After.Num());
                bool bSame=After.Num()==Again.Num();
                for (int32 I=0;bSame && I<After.Num();++I) bSame=After[I].Colour==Again[I].Colour;
                TestTrue(TEXT("A repeated frame gives the same smoke"),bSame);
                TestTrue(TEXT("Thinning never adds a puff"),After.Num()<=Before.Num() && Before.Num()<=ClawPyro::MaxPuffs);
                if (Age<=.2f)
                {
                    bool bFlash=After.Num()==Before.Num();
                    for (int32 I=0;bFlash && I<After.Num();++I) bFlash=After[I].Colour==Before[I].Colour;
                    TestTrue(TEXT("The flash keeps its full strength"),bFlash);
                }
                // The order stays, so a puff and its thinned copy can be paired by place.
                bool bOnlyThinner=true;
                for (int32 I=0,J=0;bOnlyThinner && I<After.Num();++I,++J)
                {
                    while (J<Before.Num() && Before[J].At!=After[I].At) ++J;
                    bOnlyThinner=J<Before.Num() && After[I].Half==Before[J].Half && After[I].Colour.A<=Before[J].Colour.A
                        && After[I].Colour.R==Before[J].Colour.R && After[I].Colour.G==Before[J].Colour.G && After[I].Colour.B==Before[J].Colour.B;
                }
                TestTrue(TEXT("Smoke keeps place, size and colour"),bOnlyThinner);
                for (int32 M=0;M<Lens.Marks.Num();++M)
                {
                    const ClawPyro::FMark& Mark=Lens.Marks[M];
                    const double Was=Covered(Before,Motes,Mark.At);
                    const double Now=Covered(After,Motes,Mark.At);
                    double* Sum=M==0 ? Cat : Rim;
                    Sum[0]+=Was/(M==0 ? 8.0 : 32.0);
                    Sum[1]+=Now/(M==0 ? 8.0 : 32.0);
                    TestTrue(TEXT("Smoke never gets denser in front of a mark"),Now<=Was+1.e-9);
                    if (Age<.6f) continue;
                    // The budget holds up to what layers at the border of the sight line may keep, at
                    // most .13 of their depth each, and up to rounding to eight bits.
                    double Left=0.0;
                    double Allowed=ClawPyro::LayerDepth(Mark.Most)+.004*Before.Num();
                    for (const ClawPyro::FPuff& Puff:After)
                    {
                        Left+=ClawPyro::Overlay(Lens,Puff.At,Puff.Half,Mark.At)*ClawPyro::LayerDepth(Puff.Colour.A/255.0);
                    }
                    for (const ClawPyro::FPuff& Puff:Before)
                    {
                        const double Part=ClawPyro::Overlay(Lens,Puff.At,Puff.Half,Mark.At);
                        if (Part<.5) Allowed+=FMath::Min(Part,.13)*ClawPyro::LayerDepth(Puff.Colour.A/255.0);
                    }
                    TestTrue(TEXT("Settled smoke stays within the budget of a mark"),Left<=Allowed);
                }
            }
            // The stem of the cloud stands right on this sight line, so there has to be a gain.
            if (!bLow && Age>=.6f) TestTrue(TEXT("Settled smoke opens the view of a hit cat"),Cat[1]<Cat[0]);
            AddInfo(FString::Printf(TEXT("%s +%.2f s: cat %.0f%% -> %.0f%%, rim %.0f%% -> %.0f%% covered, %d puffs"),
                bLow ? TEXT("Low haze") : TEXT("Standard"),Age,100.0*Cat[0],100.0*Cat[1],100.0*Rim[0],100.0*Rim[1],Drawn));
        }
    }

    // Splinters and burning fragments fade in front of a mark, but none is lost. Water is exempt.
    Burst.Seed=.37f;
    Burst.Life=2.35f;
    const auto Pieces=[&](float Age,float Ground,bool bArcs)
    {
        Burst.Age=Age;
        Burst.Ground=Ground;
        ClawPyro::FBatch Batch;
        if (bArcs) ClawPyro::Arcs(Burst,Lens,1.0,Batch);
        else ClawPyro::Shards(Burst,Lens,Matter,Batch);
        return Batch;
    };
    const auto Weigh=[](const ClawPyro::FBatch& Batch)
    {
        int32 Sum=0;
        for (const FColor& Colour:Batch.Colours) Sum+=Colour.A;
        return Sum;
    };
    for (const bool bLow:{true,false})
    {
        Lens.bLow=bLow;
        Lens.Marks.Reset();
        const ClawPyro::FBatch Early=Pieces(.07f,15.f,false);
        const ClawPyro::FBatch Late=Pieces(.72f,15.f,false);
        const ClawPyro::FBatch Drops=Pieces(.3f,16.f,false);
        const ClawPyro::FBatch Tails=Pieces(.72f,15.f,true);
        if (!TestTrue(TEXT("Planks throw splinters and water throws drops"),Late.Points.Num()>=4 && Drops.Points.Num()>=4)) return false;
        // One mark right behind the first piece of each kind.
        for (const ClawPyro::FBatch* Batch:{&Late,&Drops})
        {
            const TArray<FVector>& P=Batch->Points;
            const FVector Middle=.25*(P[0]+P[1]+P[2]+P[3]);
            Lens.Marks.Add(ClawPyro::FMark{Lens.Eye+(Middle-Lens.Eye)*2.0,ClawPyro::CatVeil});
        }
        TestTrue(TEXT("Splinters burst out at full strength"),Pieces(.07f,15.f,false).Colours==Early.Colours);
        TestTrue(TEXT("Drops of water stay as they are"),Pieces(.3f,16.f,false).Colours==Drops.Colours);
        const ClawPyro::FBatch Faded=Pieces(.72f,15.f,false);
        const ClawPyro::FBatch Dimmed=Pieces(.72f,15.f,true);
        TestEqual(TEXT("No splinter is lost"),Faded.Points.Num(),Late.Points.Num());
        TestEqual(TEXT("No burning fragment is lost"),Dimmed.Points.Num(),Tails.Points.Num());
        TestTrue(TEXT("A splinter in front of a mark fades"),Weigh(Faded)<Weigh(Late));
        TestTrue(TEXT("Burning fragments never get brighter"),Weigh(Dimmed)<=Weigh(Tails));
        bool bKept=Faded.Colours.Num()==Late.Colours.Num();
        for (int32 I=0;bKept && I<Late.Colours.Num();++I)
        {
            bKept=Faded.Colours[I].A<=Late.Colours[I].A && Faded.Colours[I].A>=.29*Late.Colours[I].A-1.0;
        }
        TestTrue(TEXT("A splinter keeps almost a third of its strength"),bKept);
    }

    // Only a living, uncovered and unboxed cat that was just hit asks for a clear view.
    const auto Crowd=[](std::initializer_list<TTuple<bool,bool,bool,double>> List)
    {
        TArray<TSharedPtr<FJsonValue>> Cats;
        for (const TTuple<bool,bool,bool,double>& Entry:List)
        {
            const TSharedRef<FJsonObject> Cat=MakeShared<FJsonObject>();
            Cat->SetBoolField(TEXT("alive"),Entry.Get<0>());
            Cat->SetBoolField(TEXT("covered"),Entry.Get<1>());
            Cat->SetBoolField(TEXT("box"),Entry.Get<2>());
            Cat->SetNumberField(TEXT("hurtT"),Entry.Get<3>());
            Cat->SetNumberField(TEXT("x"),10.0+Cats.Num());
            Cat->SetNumberField(TEXT("y"),20.0);
            Cat->SetNumberField(TEXT("z"),30.0);
            Cats.Add(MakeShared<FJsonValueObject>(Cat));
        }
        const TSharedRef<FJsonObject> Frame=MakeShared<FJsonObject>();
        Frame->SetArrayField(TEXT("cats"),Cats);
        return Frame;
    };
    using FEntry=TTuple<bool,bool,bool,double>;
    ClawPyro::FLens Eyes;
    ClawPyro::Watch(*Crowd({FEntry(true,true,false,.4),FEntry(true,false,true,.4),FEntry(false,false,false,.4),
        FEntry(true,false,false,9.0),FEntry(true,false,false,.4)}),Eyes);
    TestEqual(TEXT("Hidden, boxed and lost cats are never watched"),Eyes.Figures.Num(),2);
    if (TestEqual(TEXT("Only the visible hit cat asks for a clear view"),Eyes.Marks.Num(),1))
    {
        TestTrue(TEXT("The clear view points at the middle of the cat"),FVector::Dist(Eyes.Marks[0].At,FVector(28.0,60.0,52.0))<.01);
    }

    // Rims follow the ground that the host has found.
    const auto Ledges=[&](float Ground)
    {
        Burst.Ground=Ground;
        ClawPyro::FLens Other;
        ClawPyro::Rims({Burst},Other);
        return Other.Marks;
    };
    TestEqual(TEXT("A blast in the air has no rim"),Ledges(0.f).Num(),0);
    TestEqual(TEXT("Open water has no rim"),Ledges(16.f).Num(),0);
    const auto Sides=Ledges(5.f);
    if (TestEqual(TEXT("Two sides with ground give two rims"),Sides.Num(),2))
    {
        TestTrue(TEXT("Rims lie on the ground around the crater"),FVector::Dist(Sides[0].At,FVector(123.2,0.0,42.0))<.01
            && FVector::Dist(Sides[1].At,FVector(-123.2,0.0,42.0))<.01);
    }
    Burst.Ground=15.f;
    TArray<ClawPyro::FBurst> Volley;
    for (int32 I=0;I<5;++I) Volley.Add(Burst);
    ClawPyro::Rims(Volley,Eyes);
    TestEqual(TEXT("A volley cannot raise the number of marks"),Eyes.Marks.Num(),ClawPyro::MaxMarks);
    TestEqual(TEXT("Cats come before rims"),Eyes.Marks[0].Most,ClawPyro::CatVeil);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawPyroLowGlowTest,"Clawtillery.Pyro.LowGlow",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::EngineFilter)

bool FClawPyroLowGlowTest::RunTest(const FString& Parameters)
{
    // Rocket, grenade, dynamite, bell and milk churn as the host sends them on Low, one step per
    // 60 Hz tick. The burst is gone at .75 s, so tick 44 is the last one that is drawn.
    ClawPyro::FBurst Burst{};
    Burst.Life=.75f;
    for (const float Reach:{48.f,56.f,72.f,113.f,125.f})
    {
        for (const float Ground:{0.f,15.f,16.f})
        {
            Burst.Reach=Reach;
            Burst.Ground=Ground;
            const float Size=FMath::Clamp(Reach/45.f,.5f,1.8f);
            float Previous=TNumericLimits<float>::Max();
            bool bFalling=true;
            for (int32 Tick=1;Tick<=44;++Tick)
            {
                Burst.Age=Tick/60.f;
                const float Shown=ClawPyro::Glow(Burst,Size,true);
                bFalling=bFalling && Shown<=Previous;
                Previous=Shown;
                // At 30 frames per second tick 43 is the last one.
                if (Tick==43) TestTrue(TEXT("The light on Low is out before the burst ends"),Shown<1.f);
            }
            TestTrue(TEXT("The light on Low never brightens again"),bFalling);
            TestTrue(TEXT("No light is left on the last tick on Low"),Previous<1.f);
        }
    }
    Burst.Reach=113.f;
    Burst.Age=.4f;
    TestTrue(TEXT("A large blast still lights its surroundings on Low"),ClawPyro::Glow(Burst,1.8f,true)>200.f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawPyroStagingTest,"Clawtillery.Pyro.Staging",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::EngineFilter)

bool FClawPyroStagingTest::RunTest(const FString& Parameters)
{
    // Claw shot on the reef: 30 units of reach in a picture that is 1034 units tall, or 2.9 percent.
    ClawPyro::FLens Lens;
    Lens.Eye=FVector(-1100.0,0.0,60.0);
    Lens.Ahead=FVector::ForwardVector;
    Lens.Right=FVector::RightVector;
    Lens.Up=FVector::UpVector;
    Lens.Slope=.47;
    ClawPyro::FBurst Burst{};
    Burst.Hue[0]=1.f;
    Burst.Hue[1]=.6f;
    Burst.Hue[2]=.2f;
    Burst.Dust[0]=Burst.Dust[1]=Burst.Dust[2]=.8f;
    Burst.At[1]=30.f;
    Burst.Floor=28.f;
    Burst.Life=.75f;
    Burst.Seed=.37f;
    for (const bool bLow:{true,false})
    {
        Lens.bLow=bLow;
        for (const float Reach:{15.f,48.f,113.f})
        {
            for (const float Ground:{0.f,15.f})
            {
                Burst.Reach=Reach;
                Burst.Ground=Ground;
                Burst.Age=.2f;
                ClawPyro::FBatch Batch;
                ClawPyro::Bound(Burst,Lens,Batch);
                TestTrue(TEXT("Every blast shows its reach at a small cost"),Batch.Points.Num()>0 && Batch.Points.Num()/4<=(bLow ? 32 : 80));
                bool bTrue=true;
                for (int32 I=0;I+3<Batch.Points.Num();I+=4)
                {
                    // The first two corners of a band quad lie on both sides of its node.
                    FVector Arm=.5*(Batch.Points[I]+Batch.Points[I+1])-ClawPyro::Place(Burst.At);
                    if (Ground>0.f) Arm.Z=0.0;
                    bTrue=bTrue && Arm.Size()<=2.0*Reach+.01 && Arm.Size()>=.84*2.0*Reach-.01;
                }
                TestTrue(TEXT("The drawn circle is the reach that the host sent"),bTrue);
            }
        }
        const auto Pins=[&](float Reach,int32 Count)
        {
            Burst.Reach=Reach;
            Burst.Age=.2f;
            TArray<ClawPyro::FBurst> Bursts;
            for (int32 I=0;I<Count;++I) Bursts.Add(Burst);
            ClawPyro::FBatch Batch;
            for (int32 I=0;I<Count;++I) ClawPyro::Pin(Bursts,I,Lens,Batch);
            return Batch.Points.Num()/4;
        };
        TestTrue(TEXT("A tiny blast gets a pin"),Pins(15.f,1)>0);
        TestEqual(TEXT("A charge in one place gets one pin"),Pins(15.f,5),Pins(15.f,1));
        TestEqual(TEXT("A blast that is large in the picture needs none"),Pins(48.f,1),0);
    }

    // The smoke of the core waits on Low, its flash and older dust do not.
    Burst.Reach=48.f;
    ClawPyro::FMote Mote{};
    Mote.At[0]=20.f;
    Mote.At[1]=30.f;
    Mote.Size=14.f;
    Mote.Hue[0]=.32f;
    Mote.Hue[1]=.26f;
    Mote.Hue[2]=.33f;
    Mote.Alpha=.76f;
    ClawPyro::FMote Core=Mote;
    Core.At[0]=0.f;
    ClawPyro::FMote Old=Mote;
    Old.Alpha=.6f;
    Burst.Age=.1f;
    const TArray<float> Early=ClawPyro::Await({Mote,Core,Old},{Burst});
    if (TestEqual(TEXT("Every dot gets an answer"),Early.Num(),3))
    {
        TestTrue(TEXT("Fresh dust holds back but stays visible"),Early[0]<.5f && Early[0]>.3f);
        TestEqual(TEXT("The flash of the core does not wait"),Early[1],1.f);
        TestEqual(TEXT("Older dust does not dip"),Early[2],1.f);
    }
    Burst.Age=.4f;
    TestEqual(TEXT("Nothing waits after the flash"),ClawPyro::Await({Mote,Core,Old},{Burst}).Num(),0);

    // The second flash of a volley is dimmer, and no flash ever brightens again.
    ClawPyro::FBurst Second=Burst;
    float Previous=TNumericLimits<float>::Max();
    bool bFalling=true;
    for (int32 Tick=1;Tick<=36;++Tick)
    {
        Second.Age=Tick/60.f;
        Burst.Age=Second.Age+.1f;
        const float Shown=ClawPyro::Glow(Second,1.8f,true)*static_cast<float>(ClawPyro::Repeat({Burst,Second},Second));
        if (Tick==1) TestTrue(TEXT("The second flash is gentler"),Shown<.7f*ClawPyro::Glow(Second,1.8f,true));
        bFalling=bFalling && Shown<=Previous;
        Previous=Shown;
    }
    TestTrue(TEXT("A volley never brightens again"),bFalling);

    // Amber leaves the range of the yellow team, red keeps its colour.
    float Out[3];
    const float Amber[3]={1.f,.6f,.1f};
    const float Red[3]={1.f,.155f,.019f};
    ClawPyro::Woolly(Amber,Out);
    TestTrue(TEXT("Amber thread turns to raw wool"),Out[2]>.5f*Out[1]);
    ClawPyro::Woolly(Red,Out);
    TestTrue(TEXT("Red thread stays red"),FMath::IsNearlyEqual(Out[1],Red[1],.001f) && FMath::IsNearlyEqual(Out[2],Red[2],.001f));
    return true;
}
#endif

void AClawStage::SetupPyro()
{
    Streaks=MakeMesh();
    Streaks->SetMaterial(0,Embers);
    Plumes=MakeMesh();
    // Smoke first, then the sparks and ribbons that burn in front of it.
    Plumes->SetTranslucentSortPriority(-1);
    for (UProceduralMeshComponent* Layer:{Streaks.Get(),Plumes.Get()})
    {
        Layer->SetCastShadow(false);
        Layer->SetVisibleInRayTracing(false);
    }
    // Without M_Pyro the shock fronts, arcs and ribbons still work.
    if (UMaterialInterface* Rolling=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_Pyro.M_Pyro")))
    {
        Fumes=UMaterialInstanceDynamic::Create(Rolling,this);
        Plumes->SetMaterial(0,Fumes);
    }
}

void AClawStage::ClearPyro()
{
    if (Plumes) Plumes->ClearAllMeshSections();
    if (Streaks) Streaks->ClearAllMeshSections();
}

bool AClawStage::DrawPyro(const FJsonObject& Frame)
{
    TArray<ClawPyro::FBurst> Bursts;
    TArray<ClawPyro::FKnot> Knots;
    TArray<ClawPyro::FFleck> Flecks;
    if (!ClawPyro::Unpack(Frame,TEXT("bursts"),Bursts) || !ClawPyro::Unpack(Frame,TEXT("ribbons"),Knots)
        || !ClawPyro::Unpack(Frame,TEXT("flecks"),Flecks)) return false;
    FString Grade;
    Frame.TryGetStringField(TEXT("quality"),Grade);
    ClawPyro::FLens Lens;
    Lens.Eye=Camera->GetActorLocation();
    Lens.Ahead=Camera->GetActorForwardVector();
    Lens.Right=Camera->GetActorRightVector();
    Lens.Up=Camera->GetActorUpVector();
    Lens.bLow=Grade==TEXT("low");
    Frame.TryGetBoolField(TEXT("calm"),Lens.bCalm);
    // The host sends the full vertical angle in radians, see Scene.frame.
    const TSharedPtr<FJsonObject>* Shot=nullptr;
    if (Frame.TryGetObjectField(TEXT("camera"),Shot) && Shot && Shot->IsValid())
    {
        const double Angle=ClawPyro::Number(**Shot,TEXT("fov"));
        if (Angle>.2 && Angle<2.4) Lens.Slope=FMath::Tan(.5*Angle);
    }
    ClawPyro::Watch(Frame,Lens);
    if (Bursts.IsEmpty() && Knots.IsEmpty() && Flecks.IsEmpty()) Lens.Figures.Reset();
    ClawPyro::Rims(Bursts,Lens);

    FString Site;
    Frame.TryGetStringField(TEXT("level"),Site);
    ClawPyro::FMatter Matter=ClawPyro::Quarry(Site);
    TArray<ClawPyro::FTouch> Touches;
    ClawPyro::Retrace(Frame,Bursts,Matter.Pull,Touches);
    if (!Bursts.IsEmpty() || !Touches.IsEmpty())
    {
        Matter.Sunlit=-Sun->GetForwardVector();
        Matter.Key=ClawPyro::Light(Frame,TEXT("light"),.45f,1.25f);
        Matter.Fill=ClawPyro::Light(Frame,TEXT("fog"),.25f,.7f);
    }

    const auto Kindle=[this](const FVector& Where,const FLinearColor& Shine,float FlashReach)
    {
        Flash->SetWorldLocation(Where);
        Flash->SetLightColor(Shine);
        if (Flash->AttenuationRadius!=FlashReach)
        {
            // A shadowless radius change alone skips the light change set. The transform update queues it.
            Flash->SetAttenuationRadius(FlashReach);
            Flash->MarkRenderTransformDirty();
        }
    };
    // One shared light follows the brightest burst in the colour of its weapon.
    FlashLevel=0.f;
    float Pulse=1.f;
    for (const ClawPyro::FBurst& Burst:Bursts)
    {
        const float Size=FMath::Clamp(Burst.Reach/45.f,.5f,1.8f);
        const float Level=ClawPyro::Glow(Burst,Size,Lens.bLow)*static_cast<float>(ClawPyro::Repeat(Bursts,Burst));
        if (Level<1.f || Level<=FlashLevel) continue;
        FlashLevel=Level;
        Pulse=ClawPyro::Waver(Burst);
        Kindle(ClawPyro::Place(Burst.At)+FVector(0.0,0.0,45.0),
            FLinearColor(FMath::Lerp(Burst.Hue[0],1.f,.22f),FMath::Lerp(Burst.Hue[1],.8f,.22f),FMath::Lerp(Burst.Hue[2],.5f,.22f)),
            650.f*FMath::Max(1.f,Size));
    }
    // A full swing borrows the light for a moment if no blast needs it more.
    if (!Lens.bLow) for (const ClawPyro::FTouch& Touch:Touches)
    {
        const float Level=ClawPyro::Flare(Touch);
        if (Level<1.f || Level<=FlashLevel) continue;
        FlashLevel=Level;
        Pulse=1.f;
        Kindle(Touch.At+FVector(0.0,0.0,20.0),FLinearColor(1.f,.86f,.6f),380.f);
    }
    FlashLevel*=Pulse;
    Flash->SetIntensity(FlashLevel);

    const bool bSmoke=!Lens.bLow && Fumes!=nullptr;
    ClawPyro::FBatch Bands,Smoke;
    Bands.Limit=4*(Lens.bLow ? ClawPyro::LowQuads : ClawPyro::HighQuads);
    TArray<ClawPyro::FPuff> Puffs;
    // On Low most of the lingering smoke is not drawn here. It comes as large dust dots in the
    // particle stream, and these outlive the bursts. Above Low they only matter around a blast.
    TArray<ClawPyro::FMote> Motes;
    if ((Lens.bLow || !Bursts.IsEmpty() || !Lens.Marks.IsEmpty()) && !ClawPyro::Unpack(Frame,TEXT("particles"),Motes)) Motes.Reset();
    const auto Dissolve=[&]()
    {
        // Above Low the core sends no smoke of its own, so nothing has to wait there.
        const TArray<float> Waits=bSmoke ? TArray<float>() : ClawPyro::Await(Motes,Bursts);
        bool bChanged=ClawPyro::Unveil(Lens,Bursts,Puffs,Motes);
        for (int32 I=0;I<Waits.Num();++I)
        {
            if (Waits[I]>=1.f) continue;
            Motes[I].Alpha*=Waits[I];
            bChanged=true;
        }
        if (!bChanged) return;
        // Show() passes this frame on to DrawSparks right after this function. Every frame is parsed
        // for a single Show(), so the dots are never thinned twice. A broken stream is left alone.
        const_cast<FJsonObject&>(Frame).SetStringField(TEXT("particles"),
            FBase64::Encode(reinterpret_cast<const uint8*>(Motes.GetData()),static_cast<uint32>(Motes.Num()*sizeof(ClawPyro::FMote))));
    };
    if (!bSmoke)
    {
        // First in the batch, so fronts, arcs and chips draw over the haze.
        for (const ClawPyro::FBurst& Burst:Bursts) ClawPyro::Haze(Burst,Lens,Puffs);
        Dissolve();
        ClawPyro::Feather(Puffs,Lens,Bands);
        Puffs.Reset();
    }
    for (const ClawPyro::FBurst& Burst:Bursts)
    {
        ClawPyro::Shock(Burst,Lens,Bands);
        ClawPyro::Bound(Burst,Lens,Bands);
        ClawPyro::Geyser(Burst,Lens,Matter,Bands);
        ClawPyro::Arcs(Burst,Lens,Matter.Pull,Bands);
        ClawPyro::Shards(Burst,Lens,Matter,Bands);
        ClawPyro::Cinders(Burst,Lens,Matter,Bands);
        ClawPyro::Star(Burst,Lens,ClawPyro::Repeat(Bursts,Burst),Bands);
        ClawPyro::Rake(Burst,Lens,Bands);
        if (bSmoke) ClawPyro::Billow(Burst,Lens,Puffs);
    }
    for (int32 I=0;I<Bursts.Num();++I) ClawPyro::Pin(Bursts,I,Lens,Bands);
    for (const ClawPyro::FTouch& Touch:Touches) ClawPyro::Impact(Touch,Lens,Matter,Bands,bSmoke ? &Puffs : nullptr);
    ClawPyro::Trails(Knots,Lens,Bands,bSmoke ? &Puffs : nullptr);
    // Ground dust comes last and newest first. If a volley fills the puff budget, old dust
    // is dropped before any fireball or projectile trail.
    if (bSmoke)
    {
        for (int32 I=Bursts.Num()-1;I>=0;--I) ClawPyro::Kick(Bursts[I],Lens,Matter,Puffs);
        // Smoke fingers only take what is left of the budget after that.
        for (int32 I=Bursts.Num()-1;I>=0;--I) ClawPyro::Fingers(Bursts[I],Lens,Puffs,Matter.Pull);
        Dissolve();
    }
    ClawPyro::Flecks(Flecks,Lens,Bands);
    if (!Puffs.IsEmpty())
    {
        // Shade the relief from the side of the screen where the sun stands.
        const FVector Sunlit=-Sun->GetForwardVector();
        const FVector2D Toward=FVector2D(FVector::DotProduct(Sunlit,Lens.Right),
            FMath::Max(.3,FVector::DotProduct(Sunlit,Lens.Up))).GetSafeNormal();
        Fumes->SetVectorParameterValue(TEXT("Sunward"),FLinearColor(static_cast<float>(Toward.X),static_cast<float>(Toward.Y),0.f,0.f));
        Fumes->SetVectorParameterValue(TEXT("Key"),ClawPyro::Light(Frame,TEXT("light"),.45f,1.25f));
        Fumes->SetVectorParameterValue(TEXT("Fill"),ClawPyro::Light(Frame,TEXT("fog"),.25f,.7f));
        ClawPyro::Emit(Puffs,Lens,Smoke);
    }
    ClawPyro::Upload(*Streaks,Bands,256);
    ClawPyro::Upload(*Plumes,Smoke,64);
    return true;
}
