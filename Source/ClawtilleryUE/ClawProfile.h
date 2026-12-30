// Clawtillery: match, team and cat settings from the one portable Clawtillery.json beside the launcher exe.
#pragma once

#include "CoreMinimal.h"
#include "Dom/JsonObject.h"

// What happens when the last tide would take all teams at once: the default of the map, scored
// by cats and HP, or a draw.
enum class EClawTide : uint8 { Map, Points, Draw };

/** The choice as the host process reads it. The default of the map is never sent, it knows that one itself. */
inline const TCHAR* ClawTideKey(EClawTide Tide) { return Tide==EClawTide::Points ? TEXT("points") : TEXT("draw"); }

struct FClawProfile
{
    struct FMatch
    {
        FString Map=TEXT("tavern"), Scheme=TEXT("standard");
        int32 Players=4, Cats=4, Bots=0, Skill=2, Crates=-1;
        // "Die Zeche", optional in the file. A wish for the pub: with any other map it stays without effect.
        bool bTavernBill=false;
        // Last tide of a free match. By default the map decides, see FClawSetup::ScoresTide().
        EClawTide Tide=EClawTide::Map;
        // "Seltene Kisten", optional in the file and on without a word. Only "Kistenwahn" has them.
        bool bRareCrates=true;

        bool operator==(const FMatch& Other) const
        {
            return Map==Other.Map && Scheme==Other.Scheme && Players==Other.Players && Cats==Other.Cats
                && Bots==Other.Bots && Skill==Other.Skill && Crates==Other.Crates && bTavernBill==Other.bTavernBill && Tide==Other.Tide
                && bRareCrates==Other.bRareCrates;
        }
    };

    struct FCat
    {
        FString Name;
        // breed, fur, eyes, hat, body, outfit, personality, voice, dub (0 default, 1 international, 2..25 fixed)
        int32 Look[9]={};
    };
    struct FTeam
    {
        FString Name;
        FColor Color=FColor(255,255,255);
        FCat Cats[4];
    };

    // The book is optional. Unknown editions belong to newer releases.
    int32 ChapterLast=0, ChapterResume=0;
    uint32 Medals=0, CrewMask=0;
    bool bBringCrew=false, bProtectBook=false;
    void RecordChapter(int32 Page,bool bWin);
    // Stored right away, also before the first mission. ChapterLast and ChapterResume are 0 until then.
    void ChooseCrew(bool bOwn);
    static int32 ContinueChapter(int32 Page,bool bWin)
    {
        return bWin && Page<32 ? Page+1 : Page;
    }

    FMatch Match;
    FTeam Teams[4];
    // Listening preferences stay on this computer. Only the role goes with the cat.
    bool bMixVoices=false, bOnlyMyLanguage=false, bTipsy=false;
    FString VoiceBank=TEXT("defamily");
    double Sensitivity=1.;
    // Both editors use the same decimal values. Fast-math may otherwise turn
    // division by ten into multiplication by .1, which breaks exact reloads.
    static double MouseNotch(int32 Tenth)
    {
        static constexpr double Speeds[]={
            .2,.3,.4,.5,.6,.7,.8,.9,1.,1.1,1.2,1.3,1.4,1.5,1.6,1.7,1.8,1.9,
            2.,2.1,2.2,2.3,2.4,2.5,2.6,2.7,2.8,2.9,3.,3.1,3.2,3.3,3.4,3.5,3.6,3.7,3.8,3.9,
            4.,4.1,4.2,4.3,4.4,4.5,4.6,4.7,4.8,4.9,5.,5.1,5.2,5.3,5.4,5.5,5.6,5.7,5.8,5.9,6.};
        static_assert(UE_ARRAY_COUNT(Speeds)==59,"one speed for every tenth from 0.2 to 6");
        return Speeds[FMath::Clamp(Tenth,2,60)-2];
    }
    static double StepMouse(double Now,int32 Step)
    {
        // A custom value between two notches goes to the adjacent one in the chosen direction.
        const double N=Now*10.;
        const int32 At=Step>0 ? FMath::FloorToInt(N+1.e-7) :
                       Step<0 ? FMath::CeilToInt(N-1.e-7) : FMath::RoundToInt(N);
        return MouseNotch(At+Step);
    }
    // Sound and camera of this computer, in percent. Apply() does not hand them to the match.
    int32 SpeechVolume=100, EffectsVolume=100, MusicVolume=100, AmbienceVolume=100, FieldOfView=100;
    bool bUiEnglish=false;
    bool bFamilyOnly=false, bSubtitles=false, bCalmCamera=false, bNoShake=false;
    // Graphics level of this computer, "auto", "fluid", "medium" or "ultra" in the file. A change applies from the next start.
    enum EGraphics : int32 { AutoGraphics, Fluid, Medium, Ultra, GraphicsCount };
    int32 Graphics=AutoGraphics;
    FString Notice;
    bool bActive=false;

    FClawProfile() {ResetTeams();}
    bool HasTeamList() const {return bActive && bTeams;}

    void Load(bool bReadOnly);
    void Save(const FMatch& Wanted);
    // Stores teams, voices, sensitivity, sound, camera and graphics of an edited copy. The match part of the copy is ignored.
    // On failure Error holds a message for the player, and neither this profile nor the file changes.
    bool SaveTeamEdits(const FClawProfile& Edited, FString& Error);
    void Apply(FJsonObject& Init, int32 Seats, int32 PerSeat) const;
    // Start options for the stored or detected graphics level. Only reads the file. Empty if the player's own options decide.
    static FString StartFlags();
    // Full path of a file beside the launcher exe. False in the editor and in a source tree, which have no such folder.
    static bool PackFile(const TCHAR* Name, FString& File);
    // False for control and invisible characters, which a stored name never keeps.
    static bool AllowsLetter(TCHAR Letter);
    static void EscapeNonAscii(FString& Json);
    static bool SelfTest(FString& Problem);

private:
    // Text is the exact file content last read or written. Blocked says why saving is off.
    FString Path, Text, Blocked, FirstIssue;
    int32 Issues=0;
    bool bTeams=false, bCanSave=false;

    void LoadFromFolder(const FString& Folder, bool bSource, bool bReadOnly);
    bool Parse(const FString& Source, FString& Why);
    // Replaces the file with Next, but only while it still holds Text.
    bool Commit(const FString& Next, FString& Why);
    void SaveBook();
    void ResetTeams();
    static FString GraphicsFlags(const TCHAR* Args, int32 Level, const FString& Card);
};
