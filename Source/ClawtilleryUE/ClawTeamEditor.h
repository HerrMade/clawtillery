#pragma once

#include "CoreMinimal.h"
#include "ClawProfile.h"
#include "Math/RandomStream.h"
#include "Templates/Function.h"

class SWidget;

struct FClawTeamEditor
{
    enum ERow : int32 { TeamPick, TeamName, TeamColor, CatPick, CatName, LookFirst, Dub=LookFirst+8, Language, Bank, Mix, LocalOnly, Tipsy, Mouse, Save, RowCount };
    static constexpr int32 TeamLimit=20, CatLimit=16, UndoLimit=64;

    // The editable part of a profile and the place it was edited at. The stored file text stays out of it.
    struct FState
    {
        FClawProfile::FTeam Teams[4];
        FString VoiceBank;
        double Sensitivity=1.;
        bool bMixVoices=false, bOnlyMyLanguage=false, bTipsy=false, bDirty=false;
        int32 Team=0, Cat=0, Row=0, Knob=0;
        int32 SpeechVolume=100, MusicVolume=100, EffectsVolume=100, AmbienceVolume=100, FieldOfView=100;
        int32 Graphics=FClawProfile::AutoGraphics;
        bool bFamilyOnly=false, bSubtitles=false, bCalmCamera=false, bNoShake=false, bOptions=false;
    };

    // Who really speaks for a cat on this computer, and why.
    enum class EVoice : uint8 { Off, Package, Fixed, Mixed, Safe, Language };
    struct FVoice
    {
        int32 Actor=0, Wanted=INDEX_NONE; // Wanted is the fixed role of the cat, if it has one
        EVoice Why=EVoice::Package;
        bool bVaries=false; // Actor is only an example, every match draws again
        bool IsHeld() const { return Wanted!=INDEX_NONE && Wanted!=Actor; }
    };

    int32 Spin=0;
    double ShotAt=0.;
    uint64 ShotKey=0;
    FClawProfile Edited;
    FState Saved;
    TArray<FState> Past;
    int32 Team=0, Cat=0, Row=TeamPick, Caret=0, Finish=0;
    bool bOpen=false, bDirty=false, bAskDiscard=false, bTyping=false, bAll=false;
    FString Typed, Error, Flash;
    double FlashUntil=0;
    TSharedPtr<SWidget> Input;

    FString& EditName() { return Row==TeamName?Edited.Teams[Team].Name:Edited.Teams[Team].Cats[Cat].Name; }
    bool IsName() const { return Row==TeamName || Row==CatName; }
    int32 Limit() const { return Row==TeamName?TeamLimit:CatLimit; }
    void Calm() { Error.Empty();FlashUntil=0; }
    void Move(int32 Step);
    void Change(int32 Step);
    FState Now() const;
    // Call after an edit with the state from before it.
    void Keep(const FState& Before);
    bool Undo();
    // New look and timbre for the marked cat only. Name, role, language and SFW choice stay.
    void Roll(const FRandomStream& Dice);
    bool CanRestore() const;
    bool Restore();
    void Insert(const FString& Added);
    void Erase(bool bForward);
    // Moves the caret, never between the two halves of an emoji. Way is the direction it steps over one.
    void Go(int32 Place, int32 Way);
    static int32 SafeCaret(const FString& Words, int32 Place, int32 Way);
    // Largest type at which a message ends within Room. Width measures one line in layout units.
    static float AdviceSize(const FString& Words, float Wide, float Room, TFunctionRef<float(const FString&,float)> Width);
    void Tell(const FString& Words);
    FString Text(int32 Id) const;
    FString Hint() const;
    FVoice Voice(int32 Member) const;
    FString VoiceNote(const FVoice& Heard) const;
    int32 VoicePreview() const;
    int32 PreviewSeed() const { return 2+Team+Cat*4; }
    int32 PreviewLook(int32 Kind) const;
    uint64 PreviewKey() const;
    bool ShotActive(double Now) const
    {
        const double Age=Now-ShotAt;
        return ShotAt>0. && Age>=0. && Age<1.38 && ShotKey==PreviewKey();
    }
    static bool Unpack(const FString& Pixels, TArray<uint8>& Bytes);
    static bool SelfTest(FString& Problem);

    // Second page for sound, camera and graphics (F1). It shares the draft, the dirty mark and saving with the team page.
    enum EKnob : int32 { SpeechKnob, EffectsKnob, MusicKnob, AmbienceKnob, SubtitleKnob, FamilyKnob, FovKnob, CalmKnob, ShakeKnob, GraphicsKnob, KnobSave, KnobCount };
    // Index offsets of its click areas. KnobSetTap carries the new value as its step.
    static constexpr int32 KnobTap=100, KnobSetTap=200;
    bool bOptions=false;
    int32 Knob=SpeechKnob;
    void MoveKnob(int32 Step);
    void TurnKnob(int32 Step);
    void SetKnob(int32 Id, int32 Value);
    FString KnobText(int32 Id) const;
};
