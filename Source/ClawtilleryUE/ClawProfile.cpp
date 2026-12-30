#include "ClawProfile.h"
#include "ClawUi.h"
#include "ClawAdapter.h"
#include "ClawHUD.h"
#include "ClawLines.h"
#include "Dom/JsonValue.h"
#include "GenericPlatform/GenericPlatformFile.h"
#include "HAL/PlatformMisc.h"
#include "Misc/CommandLine.h"
#include "Misc/Guid.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

// Replaces a file in one step. Declared here to keep the Windows macros out of unity builds.
extern "C" __declspec(dllimport) int __stdcall MoveFileExW(const wchar_t* From,const wchar_t* To,unsigned long Flags);

namespace ClawProfileUtil
{
    constexpr int64 MaxBytes=128*1024;

    struct FLook
    {
        const TCHAR* Key;
        int32 Highest;
    };
    static const FLook LookTable[]={
        {TEXT("breed"),7},{TEXT("fur"),7},{TEXT("eyes"),5},{TEXT("hat"),11},
        {TEXT("body"),3},{TEXT("outfit"),4},{TEXT("personality"),3},{TEXT("voice"),3},{TEXT("dub"),25}
    };
    constexpr int32 LookCount=static_cast<int32>(UE_ARRAY_COUNT(LookTable));
    static_assert(LookCount==9,"FClawProfile::FCat::Look must match LookTable");
    constexpr int32 TeamNameMax=20, CatNameMax=16;
    constexpr double SlowestMouse=.2, FastestMouse=6.;
    static const TCHAR* UnsafeEdit() { return CT_UI("l\u00E4sst sich nicht sicher \u00E4ndern", "cannot be changed safely"); }

    // Sound and camera, all optional in the file.
    struct FLevel
    {
        const TCHAR* Key;
        int32 FClawProfile::* Value;
        int32 Lowest, Highest;
    };
    static const FLevel LevelTable[]={
        {TEXT("speechVolume"),&FClawProfile::SpeechVolume,0,100},
        {TEXT("effectsVolume"),&FClawProfile::EffectsVolume,0,100},
        {TEXT("musicVolume"),&FClawProfile::MusicVolume,0,100},
        {TEXT("ambienceVolume"),&FClawProfile::AmbienceVolume,0,100},
        {TEXT("fieldOfView"),&FClawProfile::FieldOfView,85,115}
    };
    struct FSwitch
    {
        const TCHAR* Key;
        bool FClawProfile::* Value;
    };
    static const FSwitch SwitchTable[]={
		{TEXT("familyOnly"),&FClawProfile::bFamilyOnly},
        {TEXT("subtitles"),&FClawProfile::bSubtitles},
        {TEXT("calmCamera"),&FClawProfile::bCalmCamera},
        {TEXT("noShake"),&FClawProfile::bNoShake}
    };
    constexpr int32 LevelCount=static_cast<int32>(UE_ARRAY_COUNT(LevelTable));
    constexpr int32 SwitchCount=static_cast<int32>(UE_ARRAY_COUNT(SwitchTable));
    static const TCHAR* const GraphicsKeys[]={TEXT("auto"),TEXT("fluid"),TEXT("medium"),TEXT("ultra")};
    static_assert(UE_ARRAY_COUNT(GraphicsKeys)==int32(FClawProfile::GraphicsCount));
    // Cards that start in Ultra or Medium without a stored choice. Any other or unknown card starts fluid.
    static const TCHAR* const UltraCards[]={TEXT("RTX 4080"),TEXT("RTX 4090"),TEXT("RTX 5070 Ti"),TEXT("RTX 5080"),TEXT("RTX 5090")};
    static const TCHAR* const MediumCards[]={TEXT("RTX 3060 Ti"),TEXT("RTX 3070"),TEXT("RTX 3080"),TEXT("RTX 3090"),
        TEXT("RTX 4060"),TEXT("RTX 4070"),TEXT("RTX 5060"),TEXT("RTX 5070")};

    static TArray<uint8> Encode(const FString& Content)
    {
        const FTCHARToUTF8 Utf(*Content,Content.Len());
        return TArray<uint8>(reinterpret_cast<const uint8*>(Utf.Get()),Utf.Length());
    }

    static bool ReadText(const FString& File,FString& Into,FString& Why)
    {
        TUniquePtr<IFileHandle> Handle(IPlatformFile::GetPlatformPhysical().OpenRead(*File));
        const int64 Size=Handle?Handle->Size():-1;
        if (Size==0) {Why=CT_UI("ist leer", "is empty");return false;}
        if (Size>MaxBytes) {Why=CT_UI("ist gr\u00F6\u00DFer als 128 KB", "is larger than 128 KB");return false;}
        TArray<uint8> Raw;
        if (Size>0) Raw.SetNumUninitialized(int32(Size));
        if (Size<0 || !Handle->Read(Raw.GetData(),Size)) {Why=CT_UI("ist nicht lesbar", "cannot be read");return false;}
        const FUTF8ToTCHAR Wide(reinterpret_cast<const ANSICHAR*>(Raw.GetData()),Raw.Num());
        Into.Reset();
        Into.AppendChars(Wide.Get(),Wide.Length());
        // Text that does not survive the round trip would be damaged by the next save.
        if (Raw.Contains(uint8(0)) || Encode(Into)!=Raw) {Why=CT_UI("ist kein UTF-8-Text", "is not UTF-8 text");return false;}
        return true;
    }

    static bool WriteText(const FString& File,const FString& Content,bool bReplace)
    {
        IPlatformFile& Disk=IPlatformFile::GetPlatformPhysical();
        const FString Temp=File+TEXT(".")+FGuid::NewGuid().ToString()+TEXT(".tmp");
        if (Disk.FileExists(*Temp)) return false;
        const TArray<uint8> Raw=Encode(Content);
        bool bDone=false,bCreated=false;
        {
            TUniquePtr<IFileHandle> Handle(Disk.OpenWrite(*Temp));
            bCreated=Handle.IsValid();
            bDone=bCreated && Handle->Write(Raw.GetData(),Raw.Num()) && Handle->Flush(true);
        }
        // 1 = replace existing, 8 = write through.
        bDone=bDone && MoveFileExW(*Temp,*File,bReplace?9:8)!=0;
        if (bCreated && !bDone) Disk.DeleteFile(*Temp);
        return bDone;
    }

    static FString HomeFolder(bool& bSource)
    {
        const FString Project=FPaths::ProjectDir();
        // A source tree only reads its own template and never writes a profile.
        bSource=WITH_EDITOR || IPlatformFile::GetPlatformPhysical().FileExists(*FPaths::ConvertRelativePathToFull(Project/TEXT("ClawtilleryUE.uproject")));
        return Project/(bSource?TEXT("Tools"):TEXT(".."));
    }

    static bool TooDeep(const FString& Json)
    {
        int32 Depth=0;
        bool bQuoted=false;
        for (int32 I=0;I<Json.Len();++I)
        {
            const TCHAR C=Json[I];
            if (C==TEXT('"')) bQuoted=!bQuoted;
            else if (bQuoted) {if (C==TEXT('\\')) ++I;}
            else if (C==TEXT('{') || C==TEXT('[')) {if (++Depth>32) return true;}
            else if (C==TEXT('}') || C==TEXT(']')) --Depth;
        }
        return false;
    }

    static bool IsPlain(TCHAR C)
    {
        return C>=32 && !(C>=127 && C<160) && !(C>=0x200B && C<=0x200F) && !(C>=0x2028 && C<=0x202E)
            && !(C>=0x2060 && C<=0x206F) && C!=0xFEFF;
    }

    // Drops characters no name may hold, including halves of broken surrogate pairs.
    static FString CleanName(const FString& Raw)
    {
        FString Clean;
        for (int32 I=0;I<Raw.Len();++I)
        {
            const TCHAR C=Raw[I];
            if ((C&0xFC00)==0xD800 && I+1<Raw.Len() && (Raw[I+1]&0xFC00)==0xDC00)
            {
                Clean.AppendChar(C);
                Clean.AppendChar(Raw[++I]);
            }
            else if (IsPlain(C) && (C&0xF800)!=0xD800) Clean.AppendChar(C);
        }
        Clean.TrimStartAndEndInline();
        return Clean;
    }

    static TSharedPtr<FJsonValue> Field(const TSharedPtr<FJsonObject>& From,const TCHAR* Key,EJson Type)
    {
        TSharedPtr<FJsonValue> Value;
        if (From.IsValid()) Value=From->TryGetField(Key);
        if (Value.IsValid() && Value->Type!=Type) Value.Reset();
        return Value;
    }

    static TSharedPtr<FJsonObject> ObjectAt(const TSharedPtr<FJsonObject>& From,const TCHAR* Key,int32 Index)
    {
        TSharedPtr<FJsonObject> Result;
        const TSharedPtr<FJsonValue> Holder=Field(From,Key,EJson::Array);
        if (!Holder.IsValid()) return Result;
        const TArray<TSharedPtr<FJsonValue>>& List=Holder->AsArray();
        const TSharedPtr<FJsonObject>* Found=nullptr;
        if (List.IsValidIndex(Index) && List[Index].IsValid() && List[Index]->TryGetObject(Found) && Found) Result=*Found;
        return Result;
    }

    // The functions below edit text which the engine parser has already accepted.
    // Replacing single values keeps the layout, unknown fields and exact numbers.
    static int32 SkipString(const FString& Json,int32 I)
    {
        for (++I;I<Json.Len() && Json[I]!=TEXT('"');++I)
        {
            if (Json[I]==TEXT('\\')) ++I;
        }
        return I+1;
    }

    // Moves I behind the value starting there and returns where its text ends without trailing space.
    static int32 SkipValue(const FString& Json,int32& I)
    {
        int32 Last=I,Depth=0;
        while (I<Json.Len())
        {
            const TCHAR C=Json[I];
            if (Depth==0 && (C==TEXT(',') || C==TEXT('}') || C==TEXT(']'))) break;
            if (C==TEXT('{') || C==TEXT('[')) ++Depth;
            else if (C==TEXT('}') || C==TEXT(']')) --Depth;
            I=C==TEXT('"')?SkipString(Json,I):I+1;
            if (!FChar::IsWhitespace(C)) Last=I;
        }
        return Last;
    }

    static bool FindElement(const FString& Json,int32 Open,int32 Index,int32& Start,int32& End)
    {
        int32 I=Open+1;
        for (int32 N=0;;++N)
        {
            while (I<Json.Len() && FChar::IsWhitespace(Json[I])) ++I;
            if (I>=Json.Len() || Json[I]==TEXT(']')) return false;
            const int32 From=I;
            const int32 Last=SkipValue(Json,I);
            if (N==Index) {Start=From;End=Last;return true;}
            if (I>=Json.Len() || Json[I]!=TEXT(',')) return false;
            ++I;
        }
    }

    static bool FindMember(const FString& Json,int32 Open,const TCHAR* Key,int32& Start,int32& End)
    {
        bool bFound=false;
        int32 I=Open+1;
        while (I<Json.Len() && Json[I]!=TEXT('}'))
        {
            if (Json[I]!=TEXT('"')) {++I;continue;}
            const int32 KeyStart=I+1;
            I=SkipString(Json,I);
            const bool bWanted=Json.Mid(KeyStart,I-1-KeyStart).Equals(Key,ESearchCase::IgnoreCase);
            while (I<Json.Len() && Json[I]!=TEXT(':')) ++I;
            ++I;
            while (I<Json.Len() && FChar::IsWhitespace(Json[I])) ++I;
            const int32 From=I;
            const int32 Last=SkipValue(Json,I);
            // Keys ignore case and the last duplicate wins, as in the parser.
            if (bWanted) {Start=From;End=Last;bFound=true;}
        }
        return bFound;
    }

    static void SetMember(FString& Json,int32 Open,const TCHAR* Key,const FString& Value)
    {
        int32 Start=0,End=0;
        if (FindMember(Json,Open,Key,Start,End))
        {
            Json=Json.Left(Start)+Value+Json.Mid(End);
            return;
        }
        int32 Next=Open+1;
        while (Next<Json.Len() && FChar::IsWhitespace(Json[Next])) ++Next;
        const bool bEmpty=Next>=Json.Len() || Json[Next]==TEXT('}');
        Json.InsertAt(Open+1,FString::Printf(TEXT("\n    \"%s\": %s%s"),Key,*Value,bEmpty?TEXT("\n"):TEXT(",")));
    }

    // OpenList and OpenEntry return where a list or a list entry starts, creating it if missing or null.
    // INDEX_NONE means something else is stored there. It is never overwritten.
    static int32 OpenList(FString& Json,int32 Open,const TCHAR* Key)
    {
        if (Open==INDEX_NONE) return INDEX_NONE;
        int32 Start=0,End=0;
        if (!FindMember(Json,Open,Key,Start,End) || Json.Mid(Start,End-Start)==TEXT("null"))
        {
            SetMember(Json,Open,Key,TEXT("[]"));
            FindMember(Json,Open,Key,Start,End);
        }
        return Json[Start]==TEXT('[')?Start:INDEX_NONE;
    }

    static int32 OpenEntry(FString& Json,int32 Open,int32 Index)
    {
        if (Open==INDEX_NONE) return INDEX_NONE;
        int32 Start=0,End=Open+1;
        for (int32 I=0;I<=Index;++I)
        {
            const int32 Tail=End;
            if (FindElement(Json,Open,I,Start,End)) continue;
            const FString Added=I==0?TEXT("{}"):TEXT(", {}");
            Json.InsertAt(Tail,Added);
            End=Tail+Added.Len();
            Start=End-2;
        }
        if (Json.Mid(Start,End-Start)==TEXT("null")) Json=Json.Left(Start)+TEXT("{}")+Json.Mid(End);
        return Json[Start]==TEXT('{')?Start:INDEX_NONE;
    }

    static FString QuotedText(const FString& Plain)
    {
        const FString Escaped=Plain.Replace(TEXT("\\"),TEXT("\\\\"),ESearchCase::CaseSensitive)
            .Replace(TEXT("\""),TEXT("\\\""),ESearchCase::CaseSensitive);
        return TEXT("\"")+Escaped+TEXT("\"");
    }

    // Short if that is exact, otherwise with all digits.
    static FString NumberText(double Value)
    {
        const FString Brief=FString::Printf(TEXT("%.6g"),Value);
        return FCString::Atod(*Brief)==Value?Brief:FString::Printf(TEXT("%.17g"),Value);
    }

    // FString's own comparison ignores case.
    static bool SameText(const FString& A,const FString& B)
    {
        return A.Equals(B,ESearchCase::CaseSensitive);
    }

    static bool SameTeams(const FClawProfile& A,const FClawProfile& B)
    {
        bool bSame=true;
        for (int32 T=0;T<4;++T)
        {
            const FClawProfile::FTeam& One=A.Teams[T];
            const FClawProfile::FTeam& Two=B.Teams[T];
            bSame=bSame && SameText(One.Name,Two.Name) && One.Color==Two.Color;
            for (int32 C=0;C<4;++C)
            {
                bSame=bSame && SameText(One.Cats[C].Name,Two.Cats[C].Name);
                for (int32 K=0;K<LookCount;++K) bSame=bSame && One.Cats[C].Look[K]==Two.Cats[C].Look[K];
            }
        }
        return bSame;
    }

    static bool SameComfort(const FClawProfile& A,const FClawProfile& B)
    {
        bool bSame=true;
        for (const FLevel& Entry:LevelTable) bSame=bSame && A.*Entry.Value==B.*Entry.Value;
        for (const FSwitch& Entry:SwitchTable) bSame=bSame && A.*Entry.Value==B.*Entry.Value;
        return bSame;
    }

    static bool SameEdits(const FClawProfile& A,const FClawProfile& B)
    {
        return SameTeams(A,B) && A.bMixVoices==B.bMixVoices && A.bOnlyMyLanguage==B.bOnlyMyLanguage && A.bTipsy==B.bTipsy
            && A.Sensitivity==B.Sensitivity && SameText(A.VoiceBank,B.VoiceBank) && SameComfort(A,B) && A.Graphics==B.Graphics && A.bUiEnglish==B.bUiEnglish;
    }

    // Brings a draft into the form the parser reads back. Returns a message if that is impossible.
    static FString Tidy(FClawProfile& Draft)
    {
        if (!(Draft.Sensitivity>=SlowestMouse && Draft.Sensitivity<=FastestMouse))
            return CT_UI("Die Mausempfindlichkeit muss zwischen 0,2 und 6 liegen.", "Mouse sensitivity must be between 0.2 and 6.");
        Draft.VoiceBank=UClawLines::KnownBank(Draft.VoiceBank);
        if (Draft.VoiceBank.IsEmpty()) return CT_UI("Diese Stimmenauswahl gibt es nicht.", "Unknown voice pack.");
        if (Draft.Graphics<0 || Draft.Graphics>=FClawProfile::GraphicsCount) return CT_UI("Diese Grafikstufe gibt es nicht.", "Unknown graphics quality.");
        for (const FLevel& Entry:LevelTable)
        {
            const int32 Percent=Draft.*Entry.Value;
            if (Percent<Entry.Lowest || Percent>Entry.Highest)
                return CT_FMT("Der Wert für \"%s\" muss zwischen %d und %d liegen.", "The value of \"%s\" must be between %d and %d.",Entry.Key,Entry.Lowest,Entry.Highest);
        }
        for (int32 T=0;T<4;++T)
        {
            FClawProfile::FTeam& Side=Draft.Teams[T];
            Side.Color.A=255;
            Side.Name=CleanName(Side.Name);
            if (Side.Name.IsEmpty() || Side.Name.Len()>TeamNameMax)
                return CT_FMT("Team %d: Der Name braucht 1 bis %d Zeichen.", "Team %d needs a name of 1 to %d characters.",T+1,TeamNameMax);
            for (int32 C=0;C<4;++C)
            {
                FClawProfile::FCat& Cat=Side.Cats[C];
                Cat.Name=CleanName(Cat.Name);
                if (Cat.Name.IsEmpty() || Cat.Name.Len()>CatNameMax)
                    return CT_FMT("Team %d, Katze %d: Der Name braucht 1 bis %d Zeichen.", "Team %d, cat %d needs a name of 1 to %d characters.",T+1,C+1,CatNameMax);
                for (int32 K=0;K<LookCount;++K)
                {
                    if (Cat.Look[K]<0 || Cat.Look[K]>LookTable[K].Highest)
                        return CT_FMT("Team %d, Katze %d: Der Wert f\u00FCr \"%s\" ist ung\u00FCltig.", "Team %d, cat %d has an invalid value for \"%s\".",T+1,C+1,LookTable[K].Key);
                }
            }
        }
        return FString();
    }

    // Writes the values in which Wanted differs from Old, or every team value for a new list.
    static bool SetEdits(FString& Json,const FClawProfile& Old,const FClawProfile& Wanted,bool bNewList)
    {
        int32 Root=0;
        Json.FindChar(TEXT('{'),Root);
        bool bFits=true;
        auto Put=[&Json,&bFits,Root](int32 Team,int32 Member,const TCHAR* Key,const FString& Value)
        {
            int32 At=OpenEntry(Json,OpenList(Json,Root,TEXT("teams")),Team);
            if (Member!=INDEX_NONE) At=OpenEntry(Json,OpenList(Json,At,TEXT("cats")),Member);
            if (At==INDEX_NONE) bFits=false;
            else SetMember(Json,At,Key,Value);
        };
        // New members go in front, so the name is written last to come first in the file.
        for (int32 T=0;T<4;++T)
        {
            const FClawProfile::FTeam& Was=Old.Teams[T];
            const FClawProfile::FTeam& Side=Wanted.Teams[T];
            for (int32 C=0;C<4;++C)
            {
                const FClawProfile::FCat& WasCat=Was.Cats[C];
                const FClawProfile::FCat& Cat=Side.Cats[C];
                for (int32 K=LookCount-1;K>=0;--K)
                {
                    if (bNewList || Cat.Look[K]!=WasCat.Look[K]) Put(T,C,LookTable[K].Key,FString::FromInt(Cat.Look[K]));
                }
                if (bNewList || !SameText(Cat.Name,WasCat.Name)) Put(T,C,TEXT("name"),QuotedText(Cat.Name));
            }
            if (bNewList || Side.Color!=Was.Color)
            {
                Put(T,INDEX_NONE,TEXT("color"),FString::Printf(TEXT("\"#%02x%02x%02x\""),
                    uint32(Side.Color.R),uint32(Side.Color.G),uint32(Side.Color.B)));
            }
            if (bNewList || !SameText(Side.Name,Was.Name)) Put(T,INDEX_NONE,TEXT("name"),QuotedText(Side.Name));
        }
        if (Wanted.bMixVoices!=Old.bMixVoices) SetMember(Json,Root,TEXT("mixVoices"),Wanted.bMixVoices?TEXT("true"):TEXT("false"));
        if (Wanted.bOnlyMyLanguage!=Old.bOnlyMyLanguage) SetMember(Json,Root,TEXT("onlyMyLanguage"),Wanted.bOnlyMyLanguage?TEXT("true"):TEXT("false"));
        if (Wanted.bTipsy!=Old.bTipsy) SetMember(Json,Root,TEXT("tipsy"),Wanted.bTipsy?TEXT("true"):TEXT("false"));
        if (Wanted.Sensitivity!=Old.Sensitivity) SetMember(Json,Root,TEXT("sensitivity"),NumberText(Wanted.Sensitivity));
        if (!SameText(Wanted.VoiceBank,Old.VoiceBank)) SetMember(Json,Root,TEXT("voiceBank"),QuotedText(Wanted.VoiceBank));
        if (Wanted.bUiEnglish!=Old.bUiEnglish) SetMember(Json,Root,TEXT("uiLanguage"),QuotedText(Wanted.bUiEnglish?TEXT("en"):TEXT("de")));
        if (Wanted.Graphics!=Old.Graphics) SetMember(Json,Root,TEXT("graphics"),QuotedText(GraphicsKeys[Wanted.Graphics]));
        // Backwards, because every new member goes in front of the one before.
        for (int32 I=SwitchCount-1;I>=0;--I)
        {
            const bool bOn=Wanted.*SwitchTable[I].Value;
            if (bOn!=Old.*SwitchTable[I].Value) SetMember(Json,Root,SwitchTable[I].Key,bOn?TEXT("true"):TEXT("false"));
        }
        for (int32 I=LevelCount-1;I>=0;--I)
        {
            const int32 Percent=Wanted.*LevelTable[I].Value;
            if (Percent!=Old.*LevelTable[I].Value) SetMember(Json,Root,LevelTable[I].Key,FString::FromInt(Percent));
        }
        return bFits;
    }

    static void SetMatch(FString& Json,const FClawProfile::FMatch& Wanted)
    {
        int32 Root=0,Start=0,End=0;
        Json.FindChar(TEXT('{'),Root);
        if (!FindMember(Json,Root,TEXT("match"),Start,End) || Json[Start]!=TEXT('{'))
        {
            SetMember(Json,Root,TEXT("match"),TEXT("{}"));
            FindMember(Json,Root,TEXT("match"),Start,End);
        }
        SetMember(Json,Start,TEXT("map"),FString::Printf(TEXT("\"%s\""),*Wanted.Map));
        SetMember(Json,Start,TEXT("scheme"),FString::Printf(TEXT("\"%s\""),*Wanted.Scheme));
        SetMember(Json,Start,TEXT("players"),FString::FromInt(Wanted.Players));
        SetMember(Json,Start,TEXT("cats"),FString::FromInt(Wanted.Cats));
        SetMember(Json,Start,TEXT("bots"),FString::FromInt(Wanted.Bots));
        SetMember(Json,Start,TEXT("skill"),FString::FromInt(Wanted.Skill));
        SetMember(Json,Start,TEXT("crates"),FString::FromInt(Wanted.Crates));
        // An older file only gets this field once the rule is switched on.
        int32 From=0,To=0;
        const bool bPoints=Wanted.Tide==EClawTide::Points,bDraw=Wanted.Tide==EClawTide::Draw;
        if (bPoints || FindMember(Json,Start,TEXT("tidePoints"),From,To))
            SetMember(Json,Start,TEXT("tidePoints"),bPoints?TEXT("true"):TEXT("false"));
        if (bDraw || FindMember(Json,Start,TEXT("tideDraw"),From,To))
            SetMember(Json,Start,TEXT("tideDraw"),bDraw?TEXT("true"):TEXT("false"));
        if (Wanted.bTavernBill || FindMember(Json,Start,TEXT("tavernBill"),From,To))
            SetMember(Json,Start,TEXT("tavernBill"),Wanted.bTavernBill?TEXT("true"):TEXT("false"));
        // Here "on" is the default, so only a switched off rule needs the field.
        if (!Wanted.bRareCrates || FindMember(Json,Start,TEXT("rareCrates"),From,To))
            SetMember(Json,Start,TEXT("rareCrates"),Wanted.bRareCrates?TEXT("true"):TEXT("false"));
    }
}

void FClawProfile::ResetTeams()
{
    using namespace ClawProfileUtil;
    static const FColor SeatColors[]={FColor(237,69,64),FColor(64,133,242),FColor(77,204,107),FColor(250,204,64)};
    for (int32 T=0;T<4;++T)
    {
        FTeam& Side=Teams[T];
        Side.Name=FString::Printf(TEXT("Team %d"),T+1);
        Side.Color=SeatColors[T];
        for (int32 C=0;C<4;++C)
        {
            FCat& Cat=Side.Cats[C];
            Cat.Name=FString::Printf(TEXT("Katze %d"),C+1);
            for (int32 K=0;K<LookCount;++K) Cat.Look[K]=K==8?0:(T*4+C)%(LookTable[K].Highest+1);
        }
    }
}

void FClawProfile::Load(bool bReadOnly)
{
    bool bSource=false;
    const FString Folder=ClawProfileUtil::HomeFolder(bSource);
    LoadFromFolder(Folder,bSource,bReadOnly);
}

void FClawProfile::LoadFromFolder(const FString& Folder,bool bSource,bool bReadOnly)
{
    using namespace ClawProfileUtil;
    IPlatformFile& Disk=IPlatformFile::GetPlatformPhysical();
    const FString Example=FPaths::ConvertRelativePathToFull(Folder/TEXT("Clawtillery.example.json"));
    Path=FPaths::ConvertRelativePathToFull(Folder/TEXT("Clawtillery.json"));
    const bool bOwn=!bSource && Disk.FileExists(*Path);
    FString Why;
    if (!ReadText(bOwn?Path:Example,Text,Why) || !Parse(Text,Why))
    {
        Notice=Blocked=CT_FMT("%s %s. Es gelten Standardwerte, die Datei bleibt unver\u00E4ndert.", "%s %s. Using defaults. The file is unchanged.",
            bOwn?TEXT("Clawtillery.json"):TEXT("Clawtillery.example.json"),*Why);
        return;
    }
    bActive=true;
    if (Issues>0)
    {
        Notice=CT_FMT("Fehlende oder ung\u00FCltige Angaben in Clawtillery.json: %d, zuerst %s. Daf\u00FCr gelten Standardwerte.", "Missing or invalid settings in Clawtillery.json (%d, starting with %s). Using defaults for those settings.",
            Issues,*FirstIssue);
    }
    bCanSave=bOwn && !bReadOnly;
    if (bOwn || bSource || bReadOnly) return;
    bCanSave=WriteText(Path,Text,false);
    if (!bCanSave) Notice=Blocked=CT_UI("Clawtillery.json l\u00E4sst sich hier nicht anlegen. Die Auswahl gilt nur bis zum Beenden.", "Cannot create Clawtillery.json here. Settings apply to this session only.");
}

bool FClawProfile::Parse(const FString& Source,FString& Why)
{
    using namespace ClawProfileUtil;
    const bool bMark=!Source.IsEmpty() && Source[0]==TCHAR(0xFEFF);
    const FString Json=bMark?Source.RightChop(1):Source;
    if (TooDeep(Json)) {Why=CT_UI("ist zu tief verschachtelt", "is nested too deeply");return false;}
    TSharedPtr<FJsonObject> Root;
    const auto Stream=TJsonReaderFactory<>::Create(Json);
    if (!FJsonSerializer::Deserialize(Stream,Root) || !Root.IsValid())
    {
        Why=CT_FMT("hat einen Fehler nahe Zeile %d", "has an error near line %d",int32(Stream->GetLineNumber()));
        return false;
    }
    double Version=0.;
    const TSharedPtr<FJsonValue> Edition=Field(Root,TEXT("version"),EJson::Number);
    if (!Edition.IsValid() || !Edition->TryGetNumber(Version) || Version!=1.)
    {
        Why=CT_UI("braucht \"version\": 1, andere Fassungen kennt dieses Spiel nicht", "needs \"version\": 1. This game cannot read other versions");
        return false;
    }

    auto Flag=[this](const FString& Where)
    {
        if (Issues++==0) FirstIssue=Where;
    };
    auto ReadWhole=[&](const TSharedPtr<FJsonObject>& From,const TCHAR* Key,int32 Low,int32 High,int32& Into,const FString& Prefix)
    {
        double N=0.;
        const TSharedPtr<FJsonValue> Value=Field(From,Key,EJson::Number);
        if (Value.IsValid() && Value->TryGetNumber(N) && N>=Low && N<=High && N==FMath::FloorToDouble(N)) Into=int32(N);
        else Flag(Prefix+Key);
    };
    auto ReadWord=[&](const TSharedPtr<FJsonObject>& From,const TCHAR* Key)
    {
        const TSharedPtr<FJsonValue> Value=Field(From,Key,EJson::String);
        return Value.IsValid()?Value->AsString():FString();
    };
    auto ReadName=[&](const TSharedPtr<FJsonObject>& From,int32 Longest,FString& Into,const FString& Prefix)
    {
        FString Clean=CleanName(ReadWord(From,TEXT("name")));
        const bool bFits=Clean.Len()<=Longest;
        if (!bFits)
        {
            // Do not cut a surrogate pair in half.
            const bool bSplit=(Clean[Longest-1]&0xFC00)==0xD800;
            Clean=Clean.Left(bSplit?Longest-1:Longest).TrimEnd();
        }
        if (Clean.IsEmpty() || !bFits) Flag(Prefix+TEXT("name"));
        if (!Clean.IsEmpty()) Into=Clean;
    };

    TSharedPtr<FJsonObject> Round;
    const TSharedPtr<FJsonValue> RoundValue=Field(Root,TEXT("match"),EJson::Object);
    if (RoundValue.IsValid()) Round=RoundValue->AsObject();
    const FString MapKey=ReadWord(Round,TEXT("map")),RuleKey=ReadWord(Round,TEXT("scheme"));
    // The setup menu owns the list of known maps and rules.
    FClawSetup Known;
    Known.Load(MapKey,RuleKey,4,4,0,2,-1);
    if (Known.LevelKey()==MapKey) Match.Map=Known.LevelKey(); else Flag(TEXT("match: map"));
    if (Known.SchemeKey()==RuleKey) Match.Scheme=Known.SchemeKey(); else Flag(TEXT("match: scheme"));
    const FString MatchPrefix=TEXT("match: ");
    ReadWhole(Round,TEXT("players"),2,4,Match.Players,MatchPrefix);
    ReadWhole(Round,TEXT("cats"),1,4,Match.Cats,MatchPrefix);
    ReadWhole(Round,TEXT("bots"),0,Match.Players,Match.Bots,MatchPrefix);
    ReadWhole(Round,TEXT("skill"),1,3,Match.Skill,MatchPrefix);
    ReadWhole(Round,TEXT("crates"),-1,4,Match.Crates,MatchPrefix);
    // Optional, files from older versions do not know "Die Zeche".
    // Every older file says false here without anybody having chosen it. So false leaves the
    // decision to the map, and a draw on every map has a field of its own.
    Match.Tide=EClawTide::Map;
    auto ReadTide=[&](const TCHAR* Key,EClawTide Rule)
    {
        if (!Round.IsValid() || !Round->HasField(Key)) return;
        const TSharedPtr<FJsonValue> Tide=Field(Round,Key,EJson::Boolean);
        if (!Tide.IsValid()) Flag(MatchPrefix+Key);
        else if (Tide->AsBool()) Match.Tide=Rule;
    };
    ReadTide(TEXT("tideDraw"),EClawTide::Draw);
    ReadTide(TEXT("tidePoints"),EClawTide::Points);
    Match.bTavernBill=false;
    if (Round.IsValid() && Round->HasField(TEXT("tavernBill")))
    {
        const TSharedPtr<FJsonValue> House=Field(Round,TEXT("tavernBill"),EJson::Boolean);
        if (House.IsValid()) Match.bTavernBill=House->AsBool();
        else Flag(MatchPrefix+TEXT("tavernBill"));
    }
    Match.bRareCrates=true;
    if (Round.IsValid() && Round->HasField(TEXT("rareCrates")))
    {
        const TSharedPtr<FJsonValue> Rare=Field(Round,TEXT("rareCrates"),EJson::Boolean);
        if (Rare.IsValid()) Match.bRareCrates=Rare->AsBool();
        else Flag(MatchPrefix+TEXT("rareCrates"));
    }

    double Speed=0.;
    const TSharedPtr<FJsonValue> SpeedValue=Field(Root,TEXT("sensitivity"),EJson::Number);
    if (SpeedValue.IsValid() && SpeedValue->TryGetNumber(Speed) && Speed>=SlowestMouse && Speed<=FastestMouse) Sensitivity=Speed;
    else Flag(TEXT("sensitivity"));

    auto Preference=[&](const TCHAR* Key)
    {
        if (!Root->HasField(Key)) return false;
        bool On=false;
        if (!Root->HasTypedField<EJson::Boolean>(Key) || !Root->TryGetBoolField(Key,On)) {Flag(Key);return false;}
        return On;
    };
    bMixVoices=Preference(TEXT("mixVoices"));
    bOnlyMyLanguage=Preference(TEXT("onlyMyLanguage"));
    bTipsy=Preference(TEXT("tipsy"));
    // Optional, files from older versions do not name a voice bank.
    VoiceBank=TEXT("defamily");
    if (Root->HasField(TEXT("voiceBank")))
    {
        const FString Bank=UClawLines::KnownBank(ReadWord(Root,TEXT("voiceBank")));
        if (Bank.IsEmpty()) Flag(TEXT("voiceBank"));
        else VoiceBank=Bank;
    }
    // Optional as well, files from older versions have no sound or camera values.
    for (const FLevel& Wish:LevelTable)
    {
        int32& Percent=this->*Wish.Value;
        Percent=100;
        if (Root->HasField(Wish.Key)) ReadWhole(Root,Wish.Key,Wish.Lowest,Wish.Highest,Percent,FString());
    }
    for (const FSwitch& Wish:SwitchTable) this->*Wish.Value=Preference(Wish.Key);
    bUiEnglish=false;
    if (Root->HasField(TEXT("uiLanguage")))
    {
        const FString Ui=ReadWord(Root,TEXT("uiLanguage"));
        bUiEnglish=Ui.Equals(TEXT("en"),ESearchCase::IgnoreCase);
        if (!bUiEnglish && !Ui.Equals(TEXT("de"),ESearchCase::IgnoreCase)) Flag(TEXT("uiLanguage"));
    }
    // Optional, without a valid entry the graphics card decides.
    Graphics=AutoGraphics;
    if (Root->HasField(TEXT("graphics")))
    {
        const FString Grade=ReadWord(Root,TEXT("graphics"));
        int32 Index=0;
        while (Index<GraphicsCount && !Grade.Equals(GraphicsKeys[Index],ESearchCase::IgnoreCase)) ++Index;
        if (Index<GraphicsCount) Graphics=Index;
        else Flag(TEXT("graphics"));
    }

    if (Root->HasField(TEXT("campaign")))
    {
        bProtectBook=true;
        const TSharedPtr<FJsonObject>* Book=nullptr;
        double Schema=0.,Last=0.,Resume=0.,Mask=0.;
        bool bPersonal=false;
        if (Root->TryGetObjectField(TEXT("campaign"),Book) && Book && Book->IsValid()
            && (*Book)->TryGetNumberField(TEXT("version"),Schema) && Schema==1.
            && (*Book)->TryGetNumberField(TEXT("last"),Last) && Last>=0 && Last<=32 && int32(Last)==Last
            && (*Book)->TryGetNumberField(TEXT("continue"),Resume) && Resume>=0 && Resume<=32 && int32(Resume)==Resume
            && (*Book)->TryGetNumberField(TEXT("wins"),Mask) && Mask>=0 && Mask<=4294967295. && double(uint32(Mask))==Mask
            && (*Book)->TryGetBoolField(TEXT("team"),bPersonal))
        {
            ChapterLast=int32(Last);ChapterResume=int32(Resume);Medals=uint32(Mask);
            bBringCrew=bPersonal;bProtectBook=false;
        }
    }

    // Without any team list the match keeps its own names and looks.
    bTeams=Field(Root,TEXT("teams"),EJson::Array).IsValid();
    if (!bTeams) Flag(TEXT("teams"));
    ResetTeams();
    for (int32 T=0;bTeams && T<4;++T)
    {
        FTeam& Side=Teams[T];
        const TSharedPtr<FJsonObject> Crew=ObjectAt(Root,TEXT("teams"),T);
        const FString TeamPrefix=FString::Printf(TEXT("Team %d: "),T+1);
        ReadName(Crew,TeamNameMax,Side.Name,TeamPrefix);
        const FString Hex=ReadWord(Crew,TEXT("color"));
        bool bHex=Hex.Len()==7 && Hex[0]==TEXT('#');
        for (int32 I=1;bHex && I<7;++I) bHex=FChar::IsHexDigit(Hex[I]);
        if (bHex) Side.Color=FColor::FromHex(Hex);
        else Flag(TeamPrefix+TEXT("color"));
        for (int32 C=0;C<4;++C)
        {
            FCat& Cat=Side.Cats[C];
            const TSharedPtr<FJsonObject> Entry=ObjectAt(Crew,TEXT("cats"),C);
            const FString CatPrefix=CT_FMT("Team %d, Katze %d: ", "Team %d, cat %d: ",T+1,C+1);
            if (T==0 && Entry.IsValid()) CrewMask|=1u<<C;
            ReadName(Entry,CatNameMax,Cat.Name,CatPrefix);
            for (int32 K=0;K<LookCount;++K)
            {
                if (K==8 && (!Entry.IsValid() || !Entry->HasField(TEXT("dub")))) continue;
                ReadWhole(Entry,LookTable[K].Key,0,LookTable[K].Highest,Cat.Look[K],CatPrefix);
            }
        }
    }
    return true;
}

void FClawProfile::RecordChapter(int32 Page,bool bWin)
{
    if (Page<1 || Page>32) return;
    ChapterLast=Page;
    ChapterResume=ContinueChapter(Page,bWin);
    if (bWin) Medals|=1u<<(Page-1);
    SaveBook();
}

void FClawProfile::ChooseCrew(bool bOwn)
{
    bBringCrew=bOwn;
    SaveBook();
}

void FClawProfile::SaveBook()
{
    using namespace ClawProfileUtil;
    // Keep progress in memory even in a read-only portable installation.
    if (!bCanSave || bProtectBook)
    {
        Notice=bProtectBook ? CT_UI("Unbekannter Kampagnenstand. Fortschritt gilt nur bis zum Beenden.", "Unrecognized campaign data. Progress applies to this session only.") :
            CT_UI("Fortschritt nur in dieser Sitzung. Clawtillery.json kann nicht gespeichert werden.", "Progress applies to this session only. Cannot save Clawtillery.json.");
        return;
    }
    FString Next=Text,Why;
    int32 Root=0,Book=0,End=0;
    Next.FindChar(TEXT('{'),Root);
    if (!FindMember(Next,Root,TEXT("campaign"),Book,End))
        SetMember(Next,Root,TEXT("campaign"),TEXT("{}"));
    if (FindMember(Next,Root,TEXT("campaign"),Book,End) && Next[Book]==TEXT('{'))
    {
        SetMember(Next,Book,TEXT("version"),TEXT("1"));
        SetMember(Next,Book,TEXT("last"),FString::FromInt(ChapterLast));
        SetMember(Next,Book,TEXT("continue"),FString::FromInt(ChapterResume));
        SetMember(Next,Book,TEXT("wins"),FString::Printf(TEXT("%u"),Medals));
        SetMember(Next,Book,TEXT("team"),bBringCrew?TEXT("true"):TEXT("false"));
        FClawProfile Check;
        if (!Check.Parse(Next,Why) || Check.bProtectBook || Check.ChapterLast!=ChapterLast
            || Check.ChapterResume!=ChapterResume || Check.Medals!=Medals || Check.bBringCrew!=bBringCrew) Why=UnsafeEdit();
        else if (Next==Text || Commit(Next,Why))
        {
            // Saved, so an earlier message about lost progress is settled.
            Notice.Reset();
            return;
        }
    }
    Notice=CT_FMT("Fortschritt nur in dieser Sitzung. Clawtillery.json %s.", "Progress applies to this session only. Clawtillery.json %s.",*Why);
}

void FClawProfile::Save(const FMatch& Wanted)
{
    using namespace ClawProfileUtil;
    Notice=Blocked;
    if (!bCanSave) return;
    FString Next=Text,Why;
    SetMatch(Next,Wanted);
    FClawProfile Check;
    if (!Check.Parse(Next,Why) || !(Check.Match==Wanted)) Why=UnsafeEdit();
    else if (Commit(Next,Why))
    {
        Match=Wanted;
        return;
    }
    Notice=CT_FMT("Clawtillery.json %s. Die Auswahl gilt nur bis zum Beenden, die Datei bleibt unver\u00E4ndert.", "Clawtillery.json %s. Your selection applies to this session only. The file is unchanged.",*Why);
}

bool FClawProfile::Commit(const FString& Next,FString& Why)
{
    using namespace ClawProfileUtil;
    FString OnDisk;
    if (!ReadText(Path,OnDisk,Why)) return false;
    if (!SameText(OnDisk,Text)) Why=CT_UI("wurde au\u00DFerhalb des Spiels ge\u00E4ndert", "was changed outside the game");
    else if (Encode(Next).Num()>MaxBytes) Why=UnsafeEdit();
    else if (!SameText(Next,Text) && !WriteText(Path,Next,true)) Why=CT_UI("ist nicht beschreibbar", "is read-only");
    else
    {
        Text=Next;
        return true;
    }
    return false;
}

bool FClawProfile::SaveTeamEdits(const FClawProfile& Edited,FString& Error)
{
    using namespace ClawProfileUtil;
    Error.Reset();
    if (!bCanSave)
    {
        Error=(Blocked.IsEmpty()?FString(CT_UI("Dieser Start speichert keine Einstellungen.", "Settings are disabled for this session.")):Blocked)
            +CT_UI(" Die \u00C4nderungen wurden nicht gespeichert.", " Changes were not saved.");
        return false;
    }
    FClawProfile Wanted=Edited;
    Error=Tidy(Wanted);
    if (!Error.IsEmpty()) return false;

    // Differences are measured against the stored text, which is what gets edited.
    FClawProfile Stored,Check;
    FString Next=Text,Why;
    const bool bKnown=Stored.Parse(Text,Why);
    const bool bNewList=!Stored.bTeams && !SameTeams(Stored,Wanted);
    if (!bKnown || !SetEdits(Next,Stored,Wanted,bNewList) || !Check.Parse(Next,Why)
        || !(Check.Match==Stored.Match) || !SameEdits(Check,Wanted)) Why=UnsafeEdit();
    else if (Commit(Next,Why))
    {
        for (int32 T=0;T<4;++T) Teams[T]=Wanted.Teams[T];
        VoiceBank=Wanted.VoiceBank;
        bMixVoices=Wanted.bMixVoices;
        bOnlyMyLanguage=Wanted.bOnlyMyLanguage;
        bTipsy=Wanted.bTipsy;
        Sensitivity=Wanted.Sensitivity;
        bUiEnglish=Wanted.bUiEnglish;
        Graphics=Wanted.Graphics;
        for (const FLevel& Entry:LevelTable) this->*Entry.Value=Wanted.*Entry.Value;
        for (const FSwitch& Entry:SwitchTable) this->*Entry.Value=Wanted.*Entry.Value;
        bTeams=Check.bTeams;
        CrewMask=Check.CrewMask;
        Notice.Reset();
        return true;
    }
    Error=CT_FMT("Clawtillery.json %s. Die \u00C4nderungen wurden nicht gespeichert, die Datei bleibt unver\u00E4ndert.", "Clawtillery.json %s. Changes were not saved. The file is unchanged.",*Why);
    return false;
}

void FClawProfile::Apply(FJsonObject& Init,int32 Seats,int32 PerSeat) const
{
    using namespace ClawProfileUtil;
    if (!bActive) return;
    Init.SetNumberField(TEXT("sensitivity"),Sensitivity);
    Init.SetBoolField(TEXT("mixVoices"),bMixVoices);
    Init.SetBoolField(TEXT("onlyMyLanguage"),bOnlyMyLanguage);
    Init.SetBoolField(TEXT("familyOnly"),bFamilyOnly);
	Init.SetBoolField(TEXT("tipsy"),bTipsy);
    if (!bTeams) return;
    TArray<TSharedPtr<FJsonValue>> List;
    for (int32 T=0;T<FMath::Min(Seats,4);++T)
    {
        const FTeam& Side=Teams[T];
        TArray<TSharedPtr<FJsonValue>> Tint,Names,Looks;
        Tint.Add(MakeShared<FJsonValueNumber>(Side.Color.R/255.));
        Tint.Add(MakeShared<FJsonValueNumber>(Side.Color.G/255.));
        Tint.Add(MakeShared<FJsonValueNumber>(Side.Color.B/255.));
        for (int32 C=0;C<FMath::Min(PerSeat,4);++C)
        {
            const FCat& Cat=Side.Cats[C];
            const auto Look=MakeShared<FJsonObject>();
            for (int32 K=0;K<LookCount;++K) Look->SetNumberField(LookTable[K].Key,Cat.Look[K]);
            Names.Add(MakeShared<FJsonValueString>(Cat.Name));
            Looks.Add(MakeShared<FJsonValueObject>(Look));
        }
        const auto Entry=MakeShared<FJsonObject>();
        Entry->SetStringField(TEXT("name"),Side.Name);
        Entry->SetArrayField(TEXT("color"),Tint);
        Entry->SetArrayField(TEXT("cats"),Names);
        Entry->SetArrayField(TEXT("looks"),Looks);
        List.Add(MakeShared<FJsonValueObject>(Entry));
    }
    Init.SetArrayField(TEXT("teams"),List);
}

FString FClawProfile::StartFlags()
{
    using namespace ClawProfileUtil;
    bool bSource=false;
    const FString File=FPaths::ConvertRelativePathToFull(HomeFolder(bSource)/TEXT("Clawtillery.json"));
    FClawProfile Stored;
    FString Json,Why;
    // A missing or refused file is no choice. Load() reports it later.
    if (!bSource && ReadText(File,Json,Why)) Stored.Parse(Json,Why);
    return GraphicsFlags(FCommandLine::Get(),Stored.Graphics,ClawRenderingCard());
}

bool FClawProfile::PackFile(const TCHAR* Name,FString& File)
{
    bool bSource=false;
    File=FPaths::ConvertRelativePathToFull(ClawProfileUtil::HomeFolder(bSource)/Name);
    return !bSource;
}

FString FClawProfile::GraphicsFlags(const TCHAR* Args,int32 Level,const FString& Card)
{
    for (const TCHAR* Own:{TEXT("ClawLow"),TEXT("ClawMedium"),TEXT("ClawUltra"),TEXT("ClawNative")})
    {
        if (FParse::Param(Args,Own)) return FString();
    }
    const bool bProbe=FParse::Param(Args,TEXT("ClawProbe"));
    if (bProbe && !FParse::Param(Args,TEXT("ClawUseProfile"))) return FString();
    if (Level==AutoGraphics)
    {
        // Automated runs must give the same result on every computer.
        Level=bProbe || FParse::Param(Args,TEXT("unattended"))?Ultra:Fluid;
        if (Level==Fluid) for (const TCHAR* Solid:ClawProfileUtil::MediumCards) if (Card.Contains(Solid)) Level=Medium;
        for (const TCHAR* Strong:ClawProfileUtil::UltraCards) if (Card.Contains(Strong)) Level=Ultra;
        // The notebook chip of that name is a good deal slower than the card.
        if (Level==Ultra && Card.Contains(TEXT("RTX 5070 Ti Laptop"))) Level=Medium;
    }
    if (Level==Ultra) return FString();
    if (Level==Medium) return TEXT(" -ClawMedium");
    // The same options as in Clawtillery-Low.cmd. A window chosen by hand keeps its size and mode.
    FString Flags=TEXT(" -ClawLow");
    if (!FParse::Param(Args,TEXT("noraytracing"))) Flags+=TEXT(" -noraytracing");
    bool bWindow=false;
    for (const TCHAR* Own:{TEXT("-ResX="),TEXT("-ResY="),TEXT("-windowed"),TEXT("-fullscreen")}) bWindow=bWindow || FCString::Stristr(Args,Own)!=nullptr;
    if (!bWindow) Flags+=TEXT(" -ResX=1920 -ResY=1080 -windowed");
    return Flags;
}

bool FClawProfile::SelfTest(FString& Problem)
{
    using namespace ClawProfileUtil;
    IPlatformFile& Disk=IPlatformFile::GetPlatformPhysical();
    Problem.Reset();
    auto Expect=[&Problem](bool bPassed,const TCHAR* Step)
    {
        if (!bPassed && Problem.IsEmpty()) Problem=FString::Printf(TEXT("Profiltest: %s"),Step);
        return bPassed;
    };
    auto ReadBytes=[&Disk](const FString& File)
    {
        TArray<uint8> Raw;
        TUniquePtr<IFileHandle> Handle(Disk.OpenRead(*File));
        const int64 Size=Handle?Handle->Size():0;
        if (Size>0 && Size<=MaxBytes)
        {
            Raw.SetNumUninitialized(int32(Size));
            if (!Handle->Read(Raw.GetData(),Size)) Raw.Reset();
        }
        return Raw;
    };
    auto WriteBytes=[&Disk](const FString& File,const TArray<uint8>& Raw)
    {
        TUniquePtr<IFileHandle> Handle(Disk.OpenWrite(*File));
        return Handle && Handle->Write(Raw.GetData(),Raw.Num()) && Handle->Flush();
    };

    bool bSource=false;
    const TArray<uint8> Shipped=ReadBytes(FPaths::ConvertRelativePathToFull(HomeFolder(bSource)/TEXT("Clawtillery.example.json")));
    if (!Expect(Shipped.Num()>0,TEXT("mitgelieferte Vorlage lesen"))) return false;
    const FString Folder=FPaths::ConvertRelativePathToFull(FPaths::ProjectSavedDir()/(TEXT("ClawTest-")+FGuid::NewGuid().ToString()));
    if (!Expect(!Disk.DirectoryExists(*Folder) && Disk.CreateDirectoryTree(*Folder),TEXT("Testordner anlegen"))) return false;
    const FString Example=Folder/TEXT("Clawtillery.example.json");
    const FString Own=Folder/TEXT("Clawtillery.json");
    const FString Foreign=Own+TEXT(".tmp");
    const TArray<uint8> Stranger=Encode(TEXT("fremde Datei"));
    Expect(WriteBytes(Example,Shipped) && WriteBytes(Foreign,Stranger),TEXT("Testdateien schreiben"));

    FClawProfile Viewer;
    Viewer.LoadFromFolder(Folder,false,true);
    Viewer.Save(Viewer.Match);
    FClawProfile ViewerDraft=Viewer;
    ViewerDraft.VoiceBank=TEXT("off");
    FString ViewerReason;
    const bool bViewerSaved=Viewer.SaveTeamEdits(ViewerDraft,ViewerReason);
    Expect(!bViewerSaved && !ViewerReason.IsEmpty() && Viewer.VoiceBank!=TEXT("off"),TEXT("Nur-Lesen lehnt den Teameditor ab"));
    Expect(Viewer.bActive && !Viewer.bCanSave && !Disk.FileExists(*Own),TEXT("Nur-Lesen legt keine Datei an"));

    FClawProfile Fresh;
    Fresh.LoadFromFolder(Folder,false,false);
    Expect(Fresh.bActive && Fresh.bCanSave && Fresh.Notice.IsEmpty() && ReadBytes(Own)==Shipped,TEXT("Anlegen als bytegleiche Kopie"));
    const FMatch Original=Fresh.Match;
    FMatch Wanted;
    Wanted.Players=2;
    Wanted.Cats=3;
    Wanted.Bots=1;
    Wanted.Skill=3;
    Wanted.Crates=2;
    Fresh.Save(Wanted);
    FClawProfile Again;
    Again.LoadFromFolder(Folder,false,false);
    Expect(Fresh.Notice.IsEmpty() && Again.bActive && Again.bCanSave && Again.Notice.IsEmpty() && Again.Match==Wanted
        && ReadBytes(Own)!=Shipped,TEXT("2x3 speichern und neu laden"));
    const TCHAR* const ExtraRules[]={TEXT("quick"),TEXT("cratechaos"),TEXT("cratecraze")};
    for (const TCHAR* Rule:ExtraRules)
    {
        FMatch Optional=Original;
        Optional.Scheme=Rule;
        Again.Save(Optional);
        FClawProfile Restored;
        Restored.LoadFromFolder(Folder,false,false);
        Expect(Again.Notice.IsEmpty() && Restored.bCanSave && Restored.Notice.IsEmpty() && Restored.Match==Optional,
            TEXT("zusaetzliches Regelwerk speichern und neu laden"));
    }
    Again.Save(Original);
    Expect(Again.Notice.IsEmpty() && ReadBytes(Own)==Shipped,TEXT("Zurueckspeichern ergibt wieder die Vorlage"));

    const FString TeamName=TEXT("M\u00FCller & M\u00F6wen \u00DF");
    auto Custom=[&TeamName](const TCHAR* Extra,int32 Players,int32 Cats,int32 Bots,int32 Skill)
    {
        return FString::Printf(TEXT(R"json({
  "version": 1,
  "notiz": {"match": {"players": 3}, "zahl": 1.2300e+02, "text": "\u00fc \"}]{[\" \\"},
  "match": {%s"map": "tavern", "scheme": "standard", "players": %d, "cats": %d, "bots": %d, "skill": %d, "eigen": [null, 12345678901234567890]},
  "sensitivity": 1.25,
  "teams": [{"name": "%s", "color": "#102030", "motto": "Miau!", "cats": [
    {"name": "J\u00f6rg", "hat": 5, "schnurrt": true},
    {"name": "Mia", "fur": 2}]}]
}
)json"),Extra,Players,Cats,Bots,Skill,*TeamName);
    };
    const FString Valid=Custom(TEXT(""),4,4,0,2);
    const TArray<uint8> Before=Encode(Valid);
    const TArray<uint8> After=Encode(Custom(TEXT("\n    \"crates\": 2,"),2,3,1,3));
    Expect(WriteBytes(Own,Before),TEXT("eigene Datei schreiben"));
    FClawProfile Live;
    Live.LoadFromFolder(Folder,false,false);
    Expect(Live.bActive && Live.bCanSave && !Live.Notice.IsEmpty() && Live.FirstIssue==TEXT("match: crates") && Live.Match.Crates==-1,
        TEXT("fehlendes Feld bekommt den Standardwert"));
    Live.Save(Wanted);
    Expect(Live.Notice.IsEmpty() && ReadBytes(Own)==After,TEXT("Speichern aendert nur die Matchwerte"));

    FClawProfile Back;
    Back.LoadFromFolder(Folder,false,false);
    Expect(Back.bActive && Back.bCanSave && Back.Match==Wanted && Back.Teams[0].Color==FColor(16,32,48)
        && Back.Teams[0].Name.Equals(TeamName,ESearchCase::CaseSensitive),TEXT("eigene Datei neu laden"));
    const auto Init=MakeShared<FJsonObject>();
    Back.Apply(*Init,Wanted.Players,Wanted.Cats);
    FString Wire;
    const auto Output=TJsonWriterFactory<>::Create(&Wire);
    FJsonSerializer::Serialize(Init,Output);
    EscapeNonAscii(Wire);
    bool bAscii=true;
    for (const TCHAR C:Wire) bAscii=bAscii && C<128;
    TSharedPtr<FJsonObject> Sent;
    const auto Input=TJsonReaderFactory<>::Create(Wire);
    const bool bSent=FJsonSerializer::Deserialize(Input,Sent) && Sent.IsValid();
    const TSharedPtr<FJsonObject> Crew=ObjectAt(Sent,TEXT("teams"),0);
    const TSharedPtr<FJsonObject> SecondLook=ObjectAt(Crew,TEXT("looks"),1);
    Expect(bAscii && bSent && Sent->GetNumberField(TEXT("sensitivity"))==1.25
        && ObjectAt(Sent,TEXT("teams"),1).IsValid() && !ObjectAt(Sent,TEXT("teams"),2).IsValid()
        && Crew.IsValid() && Crew->GetStringField(TEXT("name")).Equals(TeamName,ESearchCase::CaseSensitive)
        && Crew->GetArrayField(TEXT("cats")).Num()==3 && Crew->GetArrayField(TEXT("looks")).Num()==3
        && SecondLook.IsValid() && SecondLook->GetNumberField(TEXT("hat"))==1.,TEXT("Startdaten fuer 2x3"));

    Expect(WriteBytes(Own,Before),TEXT("Datei von aussen aendern"));
    Live.Save(Original);
    Expect(!Live.Notice.IsEmpty() && Live.Match==Wanted && ReadBytes(Own)==Before,TEXT("Aenderung von aussen bleibt erhalten"));

    const FString Refused[]={Valid.Replace(TEXT("\"version\": 1"),TEXT("\"version\": 2")),Valid.LeftChop(2)};
    const TCHAR* const RefusedSteps[]={TEXT("kuenftige Fassung bleibt erhalten"),TEXT("defektes JSON bleibt erhalten")};
    for (int32 I=0;I<2;++I)
    {
        const TArray<uint8> Kept=Encode(Refused[I]);
        const bool bWritten=WriteBytes(Own,Kept);
        FClawProfile Guarded;
        Guarded.LoadFromFolder(Folder,false,false);
        Guarded.Save(Wanted);
        FClawProfile Change=Guarded;
        Change.Teams[0].Name=TEXT("Neu");
        FString Refusal;
        const bool bSaved=Guarded.SaveTeamEdits(Change,Refusal);
        const auto Untouched=MakeShared<FJsonObject>();
        Guarded.Apply(*Untouched,4,4);
        Expect(bWritten && !bSaved && !Refusal.IsEmpty() && !SameEdits(Guarded,Change) && !Guarded.bActive && !Guarded.bCanSave && !Guarded.Notice.IsEmpty()
            && !Untouched->HasField(TEXT("sensitivity")) && !Untouched->HasField(TEXT("teams"))
            && ReadBytes(Own)==Kept,RefusedSteps[I]);
    }

    // Team editor: only edited values change, everything else keeps its exact text.
    Expect(WriteBytes(Own,Before),TEXT("Datei fuer den Teameditor schreiben"));
    FClawProfile Editor;
    Editor.LoadFromFolder(Folder,false,false);
    FClawProfile Draft=Editor;
    FString Reason;
    Expect(Editor.bCanSave && SameText(Editor.VoiceBank,TEXT("defamily")) && Editor.SaveTeamEdits(Draft,Reason) && Reason.IsEmpty()
        && ReadBytes(Own)==Before,TEXT("alte Datei laden, unveraenderter Entwurf schreibt nichts"));

    // The in-game slider edits the live profile in place. Save, reopen and restore just that
    // field in the temporary fixture. Other match, team and unrecognised values stay byte exact.
    for (int32 N=2;N<=60;++N)
    {
        Editor.Sensitivity=MouseNotch(N);
        Expect(Editor.SaveTeamEdits(Editor,Reason) && Reason.IsEmpty(),TEXT("Maustempo im Match speichern"));
    }
    FClawProfile MouseCheck;
    MouseCheck.LoadFromFolder(Folder,false,false);
    Expect(MouseCheck.Sensitivity==6. && MouseCheck.Match==Editor.Match
        && SameTeams(MouseCheck,Editor),TEXT("Maustempo nach Neustart"));
    Editor.Sensitivity=1.25;
    Expect(Editor.SaveTeamEdits(Editor,Reason) && ReadBytes(Own)==Before,TEXT("Nur Maustempo geaendert"));

    // Exercise language changes separately. The following team-edit check compares
    // every byte against the original legacy profile, which has no uiLanguage member.
    FClawProfile Toggle=Editor;
    Expect(!Toggle.bUiEnglish,TEXT("Legacy profile opens in German"));
    Toggle.bUiEnglish=true;
    Expect(Toggle.SaveTeamEdits(Toggle,Reason),TEXT("Save English in place"));
    FClawProfile English;
    English.LoadFromFolder(Folder,false,false);
    Expect(English.bUiEnglish && SameEdits(Toggle,English) && Toggle.Match==English.Match
        && English.VoiceBank==Draft.VoiceBank && SameTeams(English,Draft),TEXT("UI language is independent of audio and teams"));
    Toggle.bUiEnglish=false;
    Expect(Toggle.SaveTeamEdits(Toggle,Reason),TEXT("Switch back to German"));
    FClawProfile German;
    German.LoadFromFolder(Folder,false,false);
    Expect(!German.bUiEnglish && SameEdits(Toggle,German),TEXT("German survives restart"));

    const FString WithLanguage=FString(TEXT("{\n    \"uiLanguage\": \"de\","))+Valid.RightChop(1);
    Expect(ReadBytes(Own)==Encode(WithLanguage),TEXT("Language switch preserves all other profile bytes"));
    Expect(WriteBytes(Own,Before),TEXT("Restore legacy team editor fixture"));

    const FString Special=TEXT("\"Zw\u00F6lf\" \\ {[,]} \U0001F63A");
    Draft.Teams[0].Name=TEXT("  ")+Special+TEXT(" ");
    Draft.Teams[0].Color=FColor(1,171,205,0);
    Draft.Teams[0].Cats[0].Look[3]=7;
    Draft.Teams[0].Cats[1].Name=TEXT("mia");
    Draft.Sensitivity=1.35;
    Draft.VoiceBank=TEXT("at");
    const FString EditedText=(FString(TEXT("{\n    \"voiceBank\": \"at\","))+Valid.RightChop(1))
        .Replace(TEXT("1.25"),TEXT("1.35"))
        .Replace(*TeamName,TEXT("\\\"Zw\u00F6lf\\\" \\\\ {[,]} \U0001F63A"))
        .Replace(TEXT("#102030"),TEXT("#01abcd"))
        .Replace(TEXT("\"hat\": 5"),TEXT("\"hat\": 7"))
        .Replace(TEXT("\"Mia\""),TEXT("\"mia\""));
    Expect(Editor.SaveTeamEdits(Draft,Reason) && Reason.IsEmpty() && ReadBytes(Own)==Encode(EditedText),
        TEXT("Teameditor aendert nur die bearbeiteten Werte"));
    FClawProfile Loaded;
    Loaded.LoadFromFolder(Folder,false,false);
    Expect(Loaded.bCanSave && SameEdits(Loaded,Editor) && Loaded.Match==Editor.Match && SameText(Loaded.Teams[0].Name,Special)
        && Loaded.Teams[0].Color==FColor(1,171,205) && Loaded.Teams[0].Cats[0].Look[3]==7
        && SameText(Loaded.Teams[0].Cats[1].Name,TEXT("mia")) && Loaded.Sensitivity==1.35
        && SameText(Loaded.VoiceBank,TEXT("at")),TEXT("Teameditor mit Sonderzeichen neu laden"));

    Draft=Loaded;
    Draft.Teams[2].Cats[3].Name=TEXT("Neu");
    const bool bGrown=Loaded.SaveTeamEdits(Draft,Reason);
    Loaded.Save(Wanted);
    FClawProfile Grown;
    Grown.LoadFromFolder(Folder,false,false);
    Expect(bGrown && Loaded.Notice.IsEmpty() && Grown.Match==Wanted && SameEdits(Grown,Draft)
        && Grown.Text.Contains(TEXT("\"schnurrt\": true")) && Grown.Text.Contains(TEXT("\"motto\": \"Miau!\""))
        && Grown.Text.Contains(TEXT("\"eigen\": [null, 12345678901234567890]")),
        TEXT("fehlende Katze ergaenzen, Matchwerte getrennt speichern"));

    FClawProfile Bad[5];
    for (FClawProfile& One:Bad) One=Grown;
    Bad[0].Teams[0].Name=TEXT(" \n ");
    Bad[1].Teams[3].Cats[0].Name=FString::ChrN(CatNameMax+1,TEXT('x'));
    Bad[2].Teams[1].Cats[2].Look[7]=4;
    Bad[3].VoiceBank=TEXT("unbekannt");
    Bad[4].Sensitivity=6.01;
    for (const FClawProfile& Wrong:Bad)
    {
        const TArray<uint8> Kept=ReadBytes(Own);
        const bool bSaved=Grown.SaveTeamEdits(Wrong,Reason);
        Expect(!bSaved && !Reason.IsEmpty() && SameEdits(Grown,Draft) && ReadBytes(Own)==Kept,TEXT("ungueltiger Entwurf aendert nichts"));
    }

    Expect(WriteBytes(Own,Before),TEXT("Datei neben dem Teameditor aendern"));
    Draft.VoiceBank=TEXT("off");
    Expect(!Grown.SaveTeamEdits(Draft,Reason) && !Reason.IsEmpty() && SameText(Grown.VoiceBank,TEXT("at")) && ReadBytes(Own)==Before,
        TEXT("Teameditor ueberschreibt keine Aenderung von aussen"));

    // An old file without teams gets a list only once a team is edited.
    const FString Sparse=TEXT("{\"version\": 1, \"eigen\": {\"teams\": [7]}}");
    Expect(WriteBytes(Own,Encode(Sparse)),TEXT("Datei ohne Teamliste schreiben"));
    FClawProfile Bare;
    Bare.LoadFromFolder(Folder,false,false);
    Draft=Bare;
    Draft.VoiceBank=TEXT("off");
    Expect(Bare.SaveTeamEdits(Draft,Reason) && !Bare.bTeams
        && ReadBytes(Own)==Encode(FString(TEXT("{\n    \"voiceBank\": \"off\","))+Sparse.RightChop(1)),TEXT("Stimmenwahl legt keine Teamliste an"));
    Draft=Bare;
    Draft.Teams[1].Name=TEXT("Erste Liste");
    const bool bListed=Bare.SaveTeamEdits(Draft,Reason);
    FClawProfile Listed;
    Listed.LoadFromFolder(Folder,false,false);
    Expect(bListed && Bare.bTeams && Listed.bTeams && SameEdits(Listed,Draft) && Listed.Text.EndsWith(Sparse.RightChop(1))
        && !Listed.Text.Contains(TEXT("\"match\"")),TEXT("erste Teamliste anlegen"));

    Expect(WriteBytes(Own,Encode(TEXT("{\"version\": 1, \"voiceBank\": \"unbekannt\"}"))),TEXT("Datei mit unbekannten Stimmen schreiben"));
    FClawProfile Odd;
    Odd.LoadFromFolder(Folder,false,false);
    Draft=Odd;
    Draft.Sensitivity=2.;
    Expect(Odd.bActive && !Odd.Notice.IsEmpty() && SameText(Odd.VoiceBank,TEXT("defamily")) && Odd.SaveTeamEdits(Draft,Reason)
        && Odd.Notice.IsEmpty() && Odd.Sensitivity==2. && Odd.Text.Contains(TEXT("\"voiceBank\": \"unbekannt\"")),TEXT("unbekannte Stimmen gelten als Standard und bleiben stehen"));
    Expect(SameText(UClawLines::KnownBank(TEXT("AT")),TEXT("at")) && UClawLines::KnownBank(TEXT("unbekannt")).IsEmpty()
        && SameText(UClawLines::Choice(true,TEXT("at")),TEXT("off")),TEXT("Stimmenwahl pruefen"));

    // Sound and camera are optional. An old file keeps its text until one of them is edited.
    Expect(WriteBytes(Own,Before),TEXT("Datei fuer Ton und Kamera schreiben"));
    FClawProfile Quiet;
    Quiet.LoadFromFolder(Folder,false,false);
    Draft=Quiet;
    Expect(Quiet.bCanSave && SameComfort(Quiet,FClawProfile()) && Quiet.SaveTeamEdits(Draft,Reason) && ReadBytes(Own)==Before,
        TEXT("alte Datei ohne Ton und Kamera"));
    Draft.MusicVolume=0;
    Draft.FieldOfView=115;
    Draft.bNoShake=true;
    const FString QuietText=FString(TEXT("{\n    \"musicVolume\": 0,\n    \"fieldOfView\": 115,\n    \"noShake\": true,"))+Valid.RightChop(1);
    const bool bQuiet=Quiet.SaveTeamEdits(Draft,Reason);
    FClawProfile Heard;
    Heard.LoadFromFolder(Folder,false,false);
    Expect(bQuiet && ReadBytes(Own)==Encode(QuietText) && SameEdits(Quiet,Draft) && SameEdits(Heard,Draft)
        && Heard.MusicVolume==0 && Heard.FieldOfView==115 && Heard.bNoShake && Heard.SpeechVolume==100 && !Heard.bSubtitles,
        TEXT("Ton und Kamera speichern und neu laden"));
    Heard.Save(Wanted);
    Draft.FieldOfView=84;
    Expect(Heard.Notice.IsEmpty() && Heard.Text.Contains(TEXT("\"musicVolume\": 0,")) && !Heard.SaveTeamEdits(Draft,Reason)
        && !Reason.IsEmpty() && Heard.FieldOfView==115,TEXT("ungueltiges Sichtfeld wird abgelehnt"));
    const FString Loud=TEXT("{\"version\": 1, \"speechVolume\": 101, \"musicVolume\": \"laut\", \"fieldOfView\": 84, \"noShake\": 1, \"effectsVolume\": 40}");
    FString LoudText=Loud;
    FClawProfile Blank,Deaf;
    const bool bParsed=Blank.Parse(TEXT("{\"version\": 1}"),Reason) && Deaf.Parse(Loud,Reason);
    Draft=Deaf;
    Draft.bSubtitles=true;
    Expect(bParsed && Deaf.Issues==Blank.Issues+4 && Deaf.EffectsVolume==40 && Deaf.SpeechVolume==100 && Deaf.MusicVolume==100
        && Deaf.FieldOfView==100 && !Deaf.bNoShake && SetEdits(LoudText,Deaf,Draft,false)
        && SameText(LoudText,FString(TEXT("{\n    \"subtitles\": true,"))+Loud.RightChop(1)),
        TEXT("ungueltige Angaben zu Ton und Kamera gelten als Standard und bleiben stehen"));

    // The parser reads hand-written keys in any case, so an edit has to find them as well.
    const FString Mixed=TEXT("{\"Version\": 1, \"VoiceBank\": \"at\", \"Match\": {\"Players\": 4}, \"Teams\": [{\"Name\": \"Alt\", \"Cats\": [{\"Name\": \"Mia\", \"Hat\": 5}]}]}");
    FString MixedText=Mixed;
    FClawProfile Cased,Reread;
    const bool bCased=Cased.Parse(Mixed,Reason);
    Draft=Cased;
    Draft.VoiceBank=TEXT("off");
    Draft.Teams[0].Name=TEXT("Neu");
    Draft.Teams[0].Cats[0].Name=TEXT("Lilo");
    Draft.Teams[0].Cats[0].Look[3]=7;
    const FString MixedWanted=Mixed
        .Replace(TEXT("\"at\""),TEXT("\"off\""))
        .Replace(TEXT("\"Alt\""),TEXT("\"Neu\""))
        .Replace(TEXT("\"Mia\""),TEXT("\"Lilo\""))
        .Replace(TEXT("\"Hat\": 5"),TEXT("\"Hat\": 7"));
    Expect(bCased && SetEdits(MixedText,Cased,Draft,false) && SameText(MixedText,MixedWanted),
        TEXT("Teamwerte unter anders geschriebenen Schluesseln aendern"));
    SetMatch(MixedText,Wanted);
    Expect(Reread.Parse(MixedText,Reason) && Reread.Match==Wanted && SameEdits(Reread,Draft),
        TEXT("Matchwerte unter anders geschriebenen Schluesseln aendern"));

    // Wrongly typed containers and a full file must survive an edit attempt.
    const FString Locked[]={
        TEXT("{\"version\": 1, \"teams\": {\"alt\": 1}}"),
        TEXT("{\"version\": 1, \"teams\": [{\"cats\": \"alt\"}]}"),
        Valid+FString::ChrN(int32(MaxBytes)-Before.Num(),TEXT(' '))
    };
    for (const FString& Content:Locked)
    {
        const TArray<uint8> Kept=Encode(Content);
        const bool bWritten=WriteBytes(Own,Kept);
        FClawProfile Guarded;
        Guarded.LoadFromFolder(Folder,false,false);
        FClawProfile Change=Guarded;
        Change.Teams[0].Cats[0].Name=TEXT("Ein anderer Name");
        const bool bSaved=Guarded.SaveTeamEdits(Change,Reason);
        Expect(bWritten && Guarded.bCanSave && !bSaved && !Reason.IsEmpty() && !SameEdits(Guarded,Change)
            && ReadBytes(Own)==Kept,TEXT("unsichere Aenderung laesst die Datei stehen"));
    }

    {
        Expect(WriteBytes(Own,Encode(Valid)),TEXT("Stimmtest schreiben"));
        FClawProfile Source;
        Source.LoadFromFolder(Folder,false,false);
        FClawProfile Changes=Source;
        Changes.VoiceBank=TEXT("endry");
        Changes.bTipsy=Changes.bMixVoices=Changes.bOnlyMyLanguage=true;
        Changes.Teams[0].Cats[0].Look[8]=10;
        Changes.Teams[3].Cats[3].Look[8]=25;
        Expect(Source.SaveTeamEdits(Changes,Reason),TEXT("Sprachrollen schreiben"));
        FClawProfile Reopen;
        Reopen.LoadFromFolder(Folder,false,false);
        Expect(Reopen.bTipsy && Reopen.bMixVoices && Reopen.bOnlyMyLanguage &&
               Reopen.VoiceBank==TEXT("endry") && Reopen.Teams[0].Cats[0].Look[8]==10 &&
               Reopen.Teams[3].Cats[3].Look[8]==25,TEXT("Sprachrollen und Kneipenmodus laden"));
    }

    // Nobody has to have chosen a false for the last tide, so it leaves the rule to the map.
    {
        FClawProfile Plain,Unset,Scored,Drawn,Wrong;
        const bool bRead=Plain.Parse(Valid,Reason) && Unset.Parse(Custom(TEXT("\"tidePoints\": false, "),4,4,0,2),Reason)
            && Scored.Parse(Custom(TEXT("\"tidePoints\": true, "),4,4,0,2),Reason)
            && Drawn.Parse(Custom(TEXT("\"tidePoints\": false, \"tideDraw\": true, "),4,4,0,2),Reason)
            && Wrong.Parse(Custom(TEXT("\"tideDraw\": 1, "),4,4,0,2),Reason);
        Expect(bRead && Plain.Match.Tide==EClawTide::Map && Unset.Match.Tide==EClawTide::Map && Scored.Match.Tide==EClawTide::Points
            && Drawn.Match.Tide==EClawTide::Draw && Wrong.Match.Tide==EClawTide::Map && Drawn.Issues==Plain.Issues
            && Wrong.Issues==Plain.Issues+1,TEXT("letzte Flut lesen, ohne Wahl entscheidet die Karte"));

        Expect(WriteBytes(Own,Before),TEXT("Datei fuer die letzte Flut schreiben"));
        for (const EClawTide Rule:{EClawTide::Draw,EClawTide::Points,EClawTide::Draw,EClawTide::Map})
        {
            FClawProfile Writer,Reader;
            Writer.LoadFromFolder(Folder,false,false);
            FMatch Choice=Writer.Match;
            Choice.Tide=Rule;
            Writer.Save(Choice);
            Reader.LoadFromFolder(Folder,false,false);
            Expect(Writer.Notice.IsEmpty() && Reader.Match==Choice,TEXT("Wahl der letzten Flut speichern und laden"));
        }
    }

    // "Die Zeche" is optional and has nothing to do with the tipsy voices.
    {
        FClawProfile Plain,Agreed,Wrong;
        const bool bRead=Plain.Parse(Valid,Reason) && Agreed.Parse(Custom(TEXT("\"tavernBill\": true, "),4,4,0,2),Reason)
            && Wrong.Parse(Custom(TEXT("\"tavernBill\": 1, "),4,4,0,2),Reason);
        Expect(bRead && !Plain.Match.bTavernBill && Agreed.Match.bTavernBill && !Agreed.bTipsy && !Wrong.Match.bTavernBill
            && Agreed.Issues==Plain.Issues && Wrong.Issues==Plain.Issues+1,TEXT("Zeche lesen, ohne Angabe aus"));

        Expect(WriteBytes(Own,Before),TEXT("Datei fuer die Zeche schreiben"));
        FClawProfile Landlord;
        Landlord.LoadFromFolder(Folder,false,false);
        FMatch Evening=Landlord.Match;
        Landlord.Save(Evening);
        Expect(Landlord.Notice.IsEmpty() && ReadBytes(Own)==Encode(Custom(TEXT("\n    \"crates\": -1,"),4,4,0,2)),
            TEXT("ausgeschaltete Zeche legt kein Feld an"));
        Evening.bTavernBill=true;
        Landlord.Save(Evening);
        Expect(Landlord.Notice.IsEmpty() && ReadBytes(Own)==Encode(Custom(TEXT("\n    \"tavernBill\": true,\n    \"crates\": -1,"),4,4,0,2)),
            TEXT("eingeschaltete Zeche aendert nur ihr Feld"));

        FClawProfile Regular;
        Regular.LoadFromFolder(Folder,false,false);
        Draft=Regular;
        Draft.bTipsy=true;
        const bool bKept=Regular.Match==Evening && Regular.SaveTeamEdits(Draft,Reason);
        FClawProfile Sober;
        Sober.LoadFromFolder(Folder,false,false);
        Expect(bKept && Sober.Match==Evening && Sober.bTipsy,TEXT("Teameditor laesst die Zeche stehen"));
        Evening.bTavernBill=false;
        Sober.Save(Evening);
        FClawProfile Closed;
        Closed.LoadFromFolder(Folder,false,false);
        Expect(Sober.Notice.IsEmpty() && Closed.Match==Evening && Closed.bTipsy
            && Closed.Text.Contains(TEXT("\"eigen\": [null, 12345678901234567890]")),TEXT("Zeche ausschalten, Beschwipst und eigene Felder behalten"));
    }

    // "Seltene Kisten" is on by default, so an older file stays as it is until somebody switches it off.
    {
        FClawProfile Plain,Without,Wrong;
        const bool bRead=Plain.Parse(Valid,Reason) && Without.Parse(Custom(TEXT("\"rareCrates\": false, "),4,4,0,2),Reason)
            && Wrong.Parse(Custom(TEXT("\"rareCrates\": 0, "),4,4,0,2),Reason);
        Expect(bRead && Plain.Match.bRareCrates && !Without.Match.bRareCrates && Wrong.Match.bRareCrates
            && Without.Issues==Plain.Issues && Wrong.Issues==Plain.Issues+1,TEXT("seltene Kisten lesen, ohne Angabe an"));

        Expect(WriteBytes(Own,Before),TEXT("Datei fuer seltene Kisten schreiben"));
        FClawProfile Keeper;
        Keeper.LoadFromFolder(Folder,false,false);
        FMatch Choice=Keeper.Match;
        Keeper.Save(Choice);
        Expect(Keeper.Notice.IsEmpty() && ReadBytes(Own)==Encode(Custom(TEXT("\n    \"crates\": -1,"),4,4,0,2)),
            TEXT("eingeschaltete seltene Kisten legen kein Feld an"));
        for (const bool bWanted:{false,true})
        {
            Choice.bRareCrates=bWanted;
            Keeper.Save(Choice);
            FClawProfile Reader;
            Reader.LoadFromFolder(Folder,false,false);
            Expect(Keeper.Notice.IsEmpty() && Reader.Match==Choice,TEXT("Wahl der seltenen Kisten speichern und laden"));
        }
    }

    // The graphics level is optional as well. Its start options have to be right before the renderer exists.
    {
        Expect(WriteBytes(Own,Before),TEXT("Datei fuer die Grafikstufe schreiben"));
        FClawProfile Painter;
        Painter.LoadFromFolder(Folder,false,false);
        const bool bOldFile=Painter.Graphics==AutoGraphics;
        Draft=Painter;
        Draft.Graphics=Fluid;
        const bool bFluid=Painter.SaveTeamEdits(Draft,Reason)
            && ReadBytes(Own)==Encode(FString(TEXT("{\n    \"graphics\": \"fluid\","))+Valid.RightChop(1));
        Painter.Save(Wanted);
        FClawProfile Restarted;
        Restarted.LoadFromFolder(Folder,false,false);
        Expect(bOldFile && bFluid && Restarted.Graphics==Fluid && Restarted.Match==Wanted,TEXT("Grafikstufe speichern und neu laden"));
        Draft=Restarted;
        Draft.Graphics=Ultra;
        const bool bUltra=Restarted.SaveTeamEdits(Draft,Reason) && Restarted.Text.Contains(TEXT("\"graphics\": \"ultra\","));
        Draft.Graphics=Medium;
        FClawProfile Between=Restarted, Halfway;
        Expect(Between.SaveTeamEdits(Draft,Reason) && Halfway.Parse(Between.Text,Reason) && Halfway.Graphics==Medium,TEXT("mittlere Grafikstufe speichern und lesen"));
        Restarted=Between;
        Draft=Restarted;
        Draft.Graphics=Ultra;
        Expect(Restarted.SaveTeamEdits(Draft,Reason),TEXT("von Mittel zurueck zu Ultra"));
        Draft.Graphics=GraphicsCount;
        Expect(bUltra && !Restarted.SaveTeamEdits(Draft,Reason) && Restarted.Graphics==Ultra,TEXT("ungueltige Grafikstufe wird abgelehnt"));
        FClawProfile Vague;
        Expect(Vague.Parse(TEXT("{\"version\": 1, \"graphics\": \"schnell\"}"),Reason) && Vague.Issues==Blank.Issues+1 && Vague.Graphics==AutoGraphics,
            TEXT("unbekannte Grafikstufe gilt als automatisch"));

        const TCHAR* const Radeon=TEXT("AMD Radeon RX 6600 XT");
        const TCHAR* const GeForce=TEXT("NVIDIA GeForce RTX 4090");
        const TCHAR* const LowStart=TEXT(" -ClawLow -noraytracing -ResX=1920 -ResY=1080 -windowed");
        auto Adds=[](const TCHAR* Args,int32 Level,const TCHAR* Card,const TCHAR* Flags)
        {
            return SameText(GraphicsFlags(Args,Level,Card),Flags);
        };
        Expect(Adds(TEXT(""),AutoGraphics,Radeon,LowStart) && Adds(TEXT(""),AutoGraphics,TEXT(""),LowStart) && Adds(TEXT(""),AutoGraphics,GeForce,TEXT("")),
            TEXT("erster Start nach Grafikkarte"));
        for (const TCHAR* Middle:{TEXT("NVIDIA GeForce RTX 3070"),TEXT("NVIDIA GeForce RTX 4060"),TEXT("NVIDIA GeForce RTX 4060 Laptop GPU"),TEXT("NVIDIA GeForce RTX 3060 Ti"),TEXT("NVIDIA GeForce RTX 5070"),TEXT("NVIDIA GeForce RTX 5070 Ti Laptop GPU")})
        {
            Expect(Adds(TEXT(""),AutoGraphics,Middle,TEXT(" -ClawMedium")) && Adds(TEXT(""),Fluid,Middle,LowStart) && Adds(TEXT(""),Ultra,Middle,TEXT("")),
                TEXT("mittlere Grafikkarte startet in Mittel"));
        }
        Expect(Adds(TEXT(""),AutoGraphics,TEXT("NVIDIA GeForce RTX 5070 Ti"),TEXT("")),TEXT("RTX 5070 Ti startet in Ultra"));
        Expect(Adds(TEXT(""),AutoGraphics,TEXT("NVIDIA GeForce RTX 3060"),LowStart) && Adds(TEXT(""),Medium,Radeon,TEXT(" -ClawMedium"))
            && Adds(TEXT("-windowed"),Medium,Radeon,TEXT(" -ClawMedium")) && Adds(TEXT("-unattended"),AutoGraphics,TEXT("NVIDIA GeForce RTX 3070"),TEXT("")),
            TEXT("Mittel nach Wahl und Grafikkarte"));
        Expect(PickRenderingCard({{TEXT("Microsoft Basic Render Driver"),true},{GeForce,false},{Radeon,false}},TEXT("Microsoft Remote Display Adapter"))==GeForce
            && PickRenderingCard({{TEXT("Microsoft Basic Render Driver"),true}},Radeon)==Radeon && PickRenderingCard({},Radeon)==Radeon,
            TEXT("Grafikstufe richtet sich nach der rechnenden Karte"));
        Expect(Adds(TEXT(""),Fluid,GeForce,LowStart) && Adds(TEXT(""),Ultra,Radeon,TEXT("")),TEXT("gespeicherte Grafikstufe vor Grafikkarte"));
        for (const TCHAR* Given:{TEXT("-ClawLow"),TEXT("-ClawMedium"),TEXT("-ClawUltra"),TEXT("-ClawNative"),TEXT("-ClawProbe -unattended")})
        {
            Expect(Adds(Given,Fluid,Radeon,TEXT("")) && Adds(Given,AutoGraphics,Radeon,TEXT("")),TEXT("Startparameter vor Grafikstufe"));
        }
        Expect(Adds(TEXT("-ClawProbe -ClawUseProfile"),AutoGraphics,Radeon,TEXT("")) && Adds(TEXT("-unattended"),AutoGraphics,Radeon,TEXT(""))
            && Adds(TEXT("-ClawProbe -ClawUseProfile"),Fluid,GeForce,LowStart),TEXT("automatische Laeufe haengen nicht an der Grafikkarte"));
        Expect(Adds(TEXT("-noraytracing -windowed -ResX=1280 -ResY=720"),AutoGraphics,Radeon,TEXT(" -ClawLow"))
            && Adds(TEXT("-fullscreen"),Fluid,Radeon,TEXT(" -ClawLow -noraytracing")),TEXT("eigene Fenstergroesse bleibt"));
    }
    {
        const FString Journal=FString(TEXT("{\"campaign\":{\"version\":1,\"last\":4,\"continue\":5,\"wins\":8,\"team\":false,\"addon\":\"keep\"},"))+Valid.RightChop(1);
        Expect(WriteBytes(Own,Encode(Journal)),TEXT("Kampagnendatei schreiben"));
        FClawProfile Pilot;
        Pilot.LoadFromFolder(Folder,false,false);
        Expect(Pilot.ChapterResume==5 && Pilot.Medals==8,TEXT("Kampagnenstand laden"));
        Pilot.bBringCrew=true;
        auto Restarted=[&Folder,&Pilot]()
        {
            FClawProfile Next;
            Next.LoadFromFolder(Folder,false,false);
            return Pilot.Notice.IsEmpty() && !Next.bProtectBook && Next.ChapterLast==Pilot.ChapterLast
                && Next.ChapterResume==Pilot.ChapterResume && Next.Medals==Pilot.Medals && Next.bBringCrew;
        };
        for (int32 Page=1;Page<=32;++Page)
        {
            Pilot.RecordChapter(Page,false);
            Expect(Pilot.ChapterLast==Page && Pilot.ChapterResume==Page,TEXT("Wiederholen nach Niederlage oder Unentschieden"));
            Expect(Restarted(),TEXT("Neustart nach Niederlage oder Unentschieden"));
            Pilot.RecordChapter(Page,true);
            Expect(Pilot.ChapterLast==Page && Pilot.ChapterResume==FMath::Min(Page+1,32),TEXT("Nach Sieg weiter"));
            Expect(Restarted(),TEXT("Neustart nach Sieg"));
        }
        Pilot.Save(Wanted);
        FClawProfile Reopen;
        Reopen.LoadFromFolder(Folder,false,false);
        Expect(Reopen.Medals==0xffffffffu && Reopen.bBringCrew && Reopen.ChapterResume==32 && SameEdits(Reopen,Pilot)
               && Reopen.Text.Contains(TEXT("\"addon\":\"keep\"")),TEXT("Fortschritt plus fremde Angaben bleiben erhalten"));
        const FString Later=Journal.Replace(TEXT("\"version\":1,\"last\""),TEXT("\"version\":99,\"last\""));
        Expect(WriteBytes(Own,Encode(Later)),TEXT("Fremde Kampagnenversion vorbereiten"));
        FClawProfile Guard;
        Guard.LoadFromFolder(Folder,false,false);
        Guard.RecordChapter(1,true);
        Expect(!Guard.Notice.IsEmpty() && ReadBytes(Own)==Encode(Later),TEXT("Neuere Version bleibt unverändert"));
        Guard.ChooseCrew(true);
        Expect(!Guard.Notice.IsEmpty() && ReadBytes(Own)==Encode(Later),TEXT("Teamwahl laesst die neuere Version stehen"));

        // An old file without a campaign. The team choice counts before the first mission and starts none.
        Expect(WriteBytes(Own,Before),TEXT("alte Datei ohne Kampagne schreiben"));
        FClawProfile Captain;
        Captain.LoadFromFolder(Folder,false,false);
        const bool bNew=Captain.ChapterResume==0 && !Captain.bBringCrew && !Captain.bProtectBook;
        Captain.ChooseCrew(true);
        FClawProfile Crewed;
        Crewed.LoadFromFolder(Folder,false,false);
        Expect(bNew && Captain.Notice.IsEmpty() && Crewed.bBringCrew && !Crewed.bProtectBook && Crewed.ChapterLast==0
            && Crewed.ChapterResume==0 && Crewed.Medals==0 && Crewed.Match==Captain.Match && SameEdits(Crewed,Captain)
            && Crewed.Text.EndsWith(Valid.RightChop(1)),TEXT("Teamwahl vor der ersten Mission speichern"));

        // A failed save is reported and keeps the session going. The next good one settles the message.
        const TArray<uint8> Stored=ReadBytes(Own);
        Expect(WriteBytes(Own,Before),TEXT("Datei neben der Kampagne aendern"));
        Crewed.RecordChapter(1,true);
        Expect(!Crewed.Notice.IsEmpty() && Crewed.ChapterResume==2 && ReadBytes(Own)==Before,TEXT("Schreibfehler der Kampagne melden"));
        Expect(WriteBytes(Own,Stored),TEXT("Datei wiederherstellen"));
        Crewed.ChooseCrew(false);
        FClawProfile Settled;
        Settled.LoadFromFolder(Folder,false,false);
        Expect(Crewed.Notice.IsEmpty() && Settled.ChapterResume==2 && Settled.Medals==1 && !Settled.bBringCrew,
            TEXT("nachgeholtes Speichern raeumt die Meldung weg"));
    }
    int32 Count=0;
    Disk.IterateDirectory(*Folder,[&Count](const TCHAR*,bool)
    {
        ++Count;
        return true;
    });
    Expect(Count==3 && ReadBytes(Foreign)==Stranger,TEXT("keine Reste, fremde .tmp-Datei unveraendert"));
    bool bClean=true;
    for (const FString& File:{Example,Own,Foreign})
    {
        if (Disk.FileExists(*File)) bClean=Disk.DeleteFile(*File) && bClean;
    }
    Expect(Disk.DeleteDirectory(*Folder) && bClean,TEXT("Testordner aufraeumen"));
    return Problem.IsEmpty();
}

bool FClawProfile::AllowsLetter(TCHAR Letter)
{
    return ClawProfileUtil::IsPlain(Letter);
}

void FClawProfile::EscapeNonAscii(FString& Json)
{
    FString Plain;
    Plain.Reserve(Json.Len()+64);
    for (const TCHAR C:Json)
    {
        if (C<128) Plain.AppendChar(C);
        else Plain+=FString::Printf(TEXT("\\u%04x"),uint32(C));
    }
    Json=MoveTemp(Plain);
}
