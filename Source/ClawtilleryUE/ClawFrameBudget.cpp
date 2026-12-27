#include "ClawFrameBudget.h"
#include "Engine/Engine.h"
#include "HAL/PlatformApplicationMisc.h"
#include "Misc/App.h"
#include "Misc/CommandLine.h"
#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#endif

namespace ClawFrameBudget
{
    constexpr float SharedLimit=60.f;
    static bool ShouldLimit(bool bPrimary,bool bForeground,float Current)
    {
        return !bPrimary && !bForeground && (Current<=0.f || Current>SharedLimit);
    }

#if PLATFORM_WINDOWS
    // UE's IsFirstInstance also counts unrelated Unreal applications. Elect one
    // primary for this game only, within the current Windows session. Never wait.
    struct FSession
    {
        HANDLE Token=::CreateMutexW(nullptr,false,L"Local\\ClawtilleryUE.DisplayBudget.1");
        bool bPrimary=false;
        bool bLimited=false;
        float Previous=0.f;
        double NextCheck=0.;
        ~FSession()
        {
            if (Token)
            {
                if (bPrimary) ::ReleaseMutex(Token);
                ::CloseHandle(Token);
            }
        }
        void Check()
        {
            if (!Token || bPrimary || !GEngine) return;
            const double Now=FPlatformTime::Seconds();
            if (Now<NextCheck) return;
            NextCheck=Now+.15;
            const DWORD Result=::WaitForSingleObject(Token,0);
            bPrimary=Result==WAIT_OBJECT_0 || Result==WAIT_ABANDONED;
            const bool bActive=Result==WAIT_FAILED || FPlatformApplicationMisc::IsThisApplicationForeground();
            const float Rate=GEngine->GetMaxFPS();
            // Preserve a lower cap and do not overwrite a later external change.
            if (bLimited && Rate!=SharedLimit) bLimited=false;
            if (!bLimited && ShouldLimit(bPrimary,bActive,Rate))
            {
                Previous=Rate;
                GEngine->SetMaxFPS(SharedLimit);
                bLimited=true;
            }
            else if (bLimited && (bPrimary || bActive))
            {
                GEngine->SetMaxFPS(Previous);
                bLimited=false;
            }
        }
    };
#endif

    void Refresh()
    {
#if PLATFORM_WINDOWS
        static const bool bEnabled=FApp::IsGame() && !GIsEditor
            && !FParse::Param(FCommandLine::Get(),TEXT("ClawUncapped"));
        if (!bEnabled) return;
        static FSession Session;
        Session.Check();
#endif
    }
}

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawFrameBudgetTest,"Clawtillery.Stage.SharedDisplay",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)
bool FClawFrameBudgetTest::RunTest(const FString&)
{
    using ClawFrameBudget::ShouldLimit;
    TestFalse(TEXT("Single client"),ShouldLimit(true,false,0));
    TestFalse(TEXT("Active extra client"),ShouldLimit(false,true,144));
    TestTrue(TEXT("Background extra client"),ShouldLimit(false,false,144));
    TestTrue(TEXT("Uncapped background extra client"),ShouldLimit(false,false,0));
    TestFalse(TEXT("Lower user cap"),ShouldLimit(false,false,45));
    return true;
}
#endif
