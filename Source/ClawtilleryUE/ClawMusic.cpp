#include "ClawMusic.h"
#include "Async/Async.h"
#include "Components/AudioComponent.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "HAL/CriticalSection.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformTime.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Misc/ScopeLock.h"
#include "Serialization/Archive.h"
#include "Sound/SoundWaveProcedural.h"
#include "Templates/UniquePtr.h"
#include <atomic>

struct FClawMusicTrack
{
    int32 Id=INDEX_NONE;
    TArray<int16> Samples;
    int32 Length() const { return Samples.Num()/2; }
};

using FClawTrackPtr=TSharedPtr<const FClawMusicTrack,ESPMode::ThreadSafe>;

struct FClawMusicLoad
{
    int32 Id=INDEX_NONE;
    FClawTrackPtr Track;
    std::atomic<bool> bDone{false};
};

namespace ClawTune
{
    constexpr int32 Rate=48000;
    constexpr int64 FrameBytes=4;
    constexpr int64 MinFrames=Rate;
    constexpr int64 MaxFrames=int64(Rate)*120;
    constexpr int32 MaxVoices=2;
    constexpr int32 MaxBlock=16384;
    constexpr int32 FadeFrames=Rate*2;
    constexpr float FadeStep=1.f/float(FadeFrames);
    constexpr float FallStep=1.f/(.35f*float(Rate));
    constexpr float RiseStep=1.f/(1.5f*float(Rate));
    constexpr float Headroom=.7f;
    constexpr float Loudness=.4f;
    // Speech lowers everything a little and the band of the voices, about 250 Hz to 4 kHz, further.
    constexpr float Duck=.6f;
    constexpr float Carve=.5f;
    constexpr float BassShare=.0322f;
    constexpr float TopShare=.4077f;
    constexpr float SpeechIn=1.f/(.22f*float(Rate));
    constexpr float SpeechOut=1.f/(1.4f*float(Rate));
    constexpr float Quiet=.45f;
    // Long enough to bridge the pause between a line and its answer.
    constexpr double DuckHold=.8;
    constexpr double NoticeSeconds=2.5;

    static const TCHAR* const Names[]={TEXT("menu"),TEXT("harbor"),TEXT("tavern"),TEXT("pirates"),TEXT("aquarium"),TEXT("rooftops"),TEXT("market"),
        TEXT("bath"),TEXT("winter"),TEXT("lounge"),TEXT("backyard"),TEXT("orbit"),TEXT("kitchen"),TEXT("abbey")};
    static_assert(UE_ARRAY_COUNT(Names)==UClawMusic::Count,"Count must match the list of tracks");

    static FString PathOf(int32 Id)
    {
        const FString File=FString(Names[Id])+TEXT(".pcm");
        return FPaths::ConvertRelativePathToFull(FPaths::ProjectDir()/TEXT("runtime/Music")/File);
    }

    static int32 Resolve(int32 Id, uint32 Mask)
    {
        if (Id==INDEX_NONE || (Mask & (1u<<Id))==0u) return Id;
        return (Mask & 1u)!=0u?INDEX_NONE:0;
    }

    static int16 Pack(float Value)
    {
        return int16(FMath::Clamp<int32>(FMath::RoundToInt(Value),-32768,32767));
    }

    // Apply the menu trim once on the loader thread. Keep the shared
    // output gain, crossfade headroom and speech ducking unchanged.
    static void TrimMenu(FClawMusicTrack& Track)
    {
        if (Track.Id!=0) return;
        constexpr float MenuGain=1.995262315f; // +6 dB
        int32 Peak=1;
        for (const int16 Sample:Track.Samples) Peak=FMath::Max(Peak,FMath::Abs(int32(Sample)));
        const float Gain=FMath::Min(MenuGain,32760.f/float(Peak));
        for (int16& Sample:Track.Samples) Sample=Pack(float(Sample)*Gain);
    }

    static FClawTrackPtr Read(const FString& Path, int32 Id)
    {
        const TUniquePtr<FArchive> File(IFileManager::Get().CreateFileReader(*Path,FILEREAD_Silent));
        if (!File.IsValid()) return nullptr;
        const int64 Bytes=File->TotalSize();
        if (Bytes<MinFrames*FrameBytes || Bytes>MaxFrames*FrameBytes || Bytes%FrameBytes!=0) return nullptr;
        const auto Track=MakeShared<FClawMusicTrack,ESPMode::ThreadSafe>();
        Track->Id=Id;
        Track->Samples.SetNumUninitialized(int32(Bytes/2));
        File->Serialize(Track->Samples.GetData(),Bytes);
        if (!File->Close()) return nullptr;
        TrimMenu(*Track);
        return Track;
    }
}

struct FClawMusicMix
{
    struct FVoice
    {
        FClawTrackPtr Track;
        int32 At=0;
        float Fade=0.f;
    };

    FCriticalSection Guard;
    TArray<FVoice> Voices;
    int32 Lead=INDEX_NONE;
    int32 Place[UClawMusic::Count]={};
    float Level=1.f, Goal=1.f;
    float Speech=0.f, SpeechGoal=0.f;
    float Bass[2]={}, Top[2]={};
    TArray<int16> Block;

    void SetGoal(float Next, bool bSpeech=false)
    {
        FScopeLock Lock(&Guard);
        Goal=Next;
        SpeechGoal=bSpeech?1.f:0.f;
    }

    bool IsSilent()
    {
        FScopeLock Lock(&Guard);
        return Level<=0.f;
    }

    bool Choose(int32 Id)
    {
        FScopeLock Lock(&Guard);
        const bool bHere=Id==INDEX_NONE || Voices.ContainsByPredicate([Id](const FVoice& Voice) { return Voice.Track->Id==Id; });
        if (bHere) Lead=Id;
        return bHere;
    }

    void Add(const FClawTrackPtr& Track)
    {
        FScopeLock Lock(&Guard);
        FVoice& Voice=Voices.AddDefaulted_GetRef();
        Voice.Track=Track;
        Voice.At=Place[Track->Id]%Track->Length();
        Lead=Track->Id;
    }

    int32 Tidy()
    {
        TArray<FVoice> Gone;
        FScopeLock Lock(&Guard);
        for (int32 Index=Voices.Num()-1;Index>=0;--Index)
        {
            const int32 Id=Voices[Index].Track->Id;
            if (Voices[Index].Fade>0.f || Id==Lead) continue;
            Place[Id]=Voices[Index].At;
            Gone.Add(MoveTemp(Voices[Index]));
            Voices.RemoveAt(Index);
        }
        return Voices.Num();
    }

    void Clear()
    {
        TArray<FVoice> Gone;
        FScopeLock Lock(&Guard);
        Lead=INDEX_NONE;
        Gone=MoveTemp(Voices);
        Voices.Reset();
    }

    void Render(int16* Out, int32 Frames)
    {
        FScopeLock Lock(&Guard);
        for (int32 Frame=0;Frame<Frames;++Frame)
        {
            Level=FMath::Clamp(Goal,Level-ClawTune::FallStep,Level+ClawTune::RiseStep);
            Speech=FMath::Clamp(SpeechGoal,Speech-ClawTune::SpeechOut,Speech+ClawTune::SpeechIn);
            float Sum[2]={};
            for (FVoice& Voice:Voices)
            {
                const float Aim=Voice.Track->Id==Lead?1.f:0.f;
                Voice.Fade=FMath::Clamp(Aim,Voice.Fade-ClawTune::FadeStep,Voice.Fade+ClawTune::FadeStep);
                if (Voice.Fade<=0.f) continue;
                const float Gain=Voice.Fade<1.f?FMath::Sin(Voice.Fade*.5f*UE_PI):1.f;
                const int16* Sample=Voice.Track->Samples.GetData()+Voice.At*2;
                Sum[0]+=Gain*float(Sample[0]);
                Sum[1]+=Gain*float(Sample[1]);
                Voice.At=Voice.At+1<Voice.Track->Length()?Voice.At+1:0;
            }
            // Without speech the music passes unchanged. The filters still run, so a line cannot click.
            const float Scale=Level*ClawTune::Headroom;
            const float Under=Speech*Speech*(3.f-2.f*Speech);
            const float Body=1.f-(1.f-ClawTune::Duck)*Under;
            const float Notch=ClawTune::Duck*(1.f-ClawTune::Carve)*Under;
            for (int32 Side=0;Side<2;++Side)
            {
                Bass[Side]+=ClawTune::BassShare*(Sum[Side]-Bass[Side]);
                Top[Side]+=ClawTune::TopShare*(Sum[Side]-Top[Side]);
                Out[Frame*2+Side]=ClawTune::Pack((Sum[Side]*Body-(Top[Side]-Bass[Side])*Notch)*Scale);
            }
        }
    }

    void Feed(USoundWaveProcedural& Target, int32 Needed)
    {
        const int32 Frames=FMath::Clamp((Needed+1)/2,1,ClawTune::MaxBlock);
        Block.SetNumUninitialized(Frames*2);
        Render(Block.GetData(),Frames);
        Target.QueueAudio(reinterpret_cast<const uint8*>(Block.GetData()),Frames*int32(ClawTune::FrameBytes));
    }
};

UClawMusic::UClawMusic()
{
    PrimaryComponentTick.bCanEverTick=false;
}

UClawMusic* UClawMusic::For(AActor* Actor)
{
    static const bool bAllowed=!FParse::Param(FCommandLine::Get(),TEXT("NoSound"))
        && (!FParse::Param(FCommandLine::Get(),TEXT("ClawProbe")) || FParse::Param(FCommandLine::Get(),TEXT("ClawProbeVoice")))
        && !FParse::Param(FCommandLine::Get(),TEXT("ClawNoMusic"));
    if (!bAllowed || !Actor) return nullptr;
    if (UClawMusic* Found=Actor->FindComponentByClass<UClawMusic>()) return Found;
    UClawMusic* Made=NewObject<UClawMusic>(Actor);
    Actor->AddInstanceComponent(Made);
    Made->RegisterComponent();
    return Made;
}

int32 UClawMusic::Find(const FString& Name)
{
    // Reuse the matching score without loading a second copy of its PCM data.
    if (Name==TEXT("hirnsdorf") || Name==TEXT("casa") || Name==TEXT("hdorf") ||
        Name==TEXT("b54") || Name==TEXT("tankstelle")) return Find(TEXT("backyard"));
    if (Name==TEXT("graz")) return Find(TEXT("rooftops"));
    if (Name==TEXT("schloss")) return Find(TEXT("abbey"));
    if (Name==TEXT("weedshop")) return Find(TEXT("market"));
    for (int32 Id=0;Id<Count;++Id)
    {
        if (Name.Equals(ClawTune::Names[Id],ESearchCase::CaseSensitive)) return Id;
    }
    return 0;
}

bool UClawMusic::IsRunning() const
{
    return IsValid(Speaker.Get()) && Speaker->IsPlaying();
}

void UClawMusic::Follow(int32 Track, bool bQuiet, bool bSpeaking, bool bPending)
{
    UWorld* World=GetWorld();
    if (!World || !World->GetAudioDeviceRaw()) return;
    if (Track>=0 && Track<Count) Wanted=Track;
    const double Now=FPlatformTime::Seconds();
    if (bSpeaking) DuckUntil=Now+ClawTune::DuckHold;
    if (!bOn)
    {
        if (!Mix.IsValid()) return;
        Mix->SetGoal(0.f);
        if (!IsRunning() || Mix->IsSilent()) Halt();
        return;
    }
    if (!Mix.IsValid()) Mix=MakeShared<FClawMusicMix,ESPMode::ThreadSafe>();
    Mix->SetGoal((bQuiet?ClawTune::Quiet:1.f)*UserShare,bPending || Now<DuckUntil);
    TakeLoad();
    const int32 Running=Mix->Tidy();
    const int32 Id=ClawTune::Resolve(Wanted,Broken);
    if (!Mix->Choose(Id) && !Load.IsValid() && Running<ClawTune::MaxVoices) StartLoad(Id);
    if (Running>0) KeepPlaying(Now);
}

void UClawMusic::StartLoad(int32 Id)
{
    const auto Job=MakeShared<FClawMusicLoad,ESPMode::ThreadSafe>();
    Job->Id=Id;
    Load=Job;
    Async(EAsyncExecution::ThreadPool,[Job,Path=ClawTune::PathOf(Id)]()
    {
        Job->Track=ClawTune::Read(Path,Job->Id);
        Job->bDone.store(true,std::memory_order_release);
    });
}

void UClawMusic::TakeLoad()
{
    if (!Load.IsValid() || !Load->bDone.load(std::memory_order_acquire)) return;
    const FClawTrackPtr Track=Load->Track;
    const int32 Id=Load->Id;
    Load.Reset();
    if (!Track.IsValid())
    {
        Broken|=1u<<Id;
        UE_LOG(LogTemp,Warning,TEXT("Clawtillery: music track %s is missing or unusable"),ClawTune::Names[Id]);
    }
    else if (Id==ClawTune::Resolve(Wanted,Broken)) Mix->Add(Track);
}

void UClawMusic::KeepPlaying(double Now)
{
    if (IsRunning() || Now<RetryAt) return;
    RetryAt=Now+1.;
    if (!IsValid(Speaker.Get()))
    {
        Speaker=NewObject<UAudioComponent>(GetOwner());
        Speaker->SetAutoActivate(false);
        Speaker->bAutoDestroy=false;
        Speaker->bAllowSpatialization=false;
        Speaker->bIsUISound=true;
        Speaker->RegisterComponent();
    }
    if (!IsValid(Wave.Get()))
    {
        Wave=NewObject<USoundWaveProcedural>(this);
        Wave->SetSampleRate(uint32(ClawTune::Rate));
        Wave->NumChannels=2;
        Wave->Duration=10000.f;
        Wave->OnSoundWaveProceduralUnderflow.BindLambda([Source=Mix](USoundWaveProcedural* Target,int32 Needed)
        {
            if (Target) Source->Feed(*Target,Needed);
        });
    }
    Speaker->SetSound(Wave.Get());
    Speaker->SetVolumeMultiplier(ClawTune::Loudness);
    Speaker->Play();
    ++MusicStarts;
}

void UClawMusic::SetVolume(float Share)
{
    UserShare=FMath::IsFinite(Share)?FMath::Clamp(Share,0.f,1.f):1.f;
}

bool UClawMusic::Toggle()
{
    bOn=!bOn;
    if (bOn) Broken=0;
    return bOn;
}

void UClawMusic::Announce(const FString& Text, FString& Slot)
{
    if (!Shown.IsEmpty() && Slot==Shown) Slot.Empty();
    Shown=Text;
    ShownUntil=FPlatformTime::Seconds()+ClawTune::NoticeSeconds;
}

void UClawMusic::TickNotice(FString& Slot)
{
    if (Shown.IsEmpty()) return;
    if (FPlatformTime::Seconds()<ShownUntil)
    {
        if (Slot.IsEmpty()) Slot=Shown;
        return;
    }
    if (Slot==Shown) Slot.Empty();
    Shown.Empty();
}

void UClawMusic::Halt()
{
    Load.Reset();
    if (IsValid(Speaker.Get()))
    {
        Speaker->Stop();
        Speaker->SetSound(nullptr);
    }
    if (Mix.IsValid()) Mix->Clear();
    Mix.Reset();
    Wave=nullptr;
    RetryAt=0.;
}

void UClawMusic::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
    Halt();
    Speaker=nullptr;
    Super::EndPlay(EndPlayReason);
}

namespace ClawTune
{
    static const TCHAR* Scan(const FClawMusicTrack& Track, int32& PeakAt, int32& Step)
    {
        const int16* const Data=Track.Samples.GetData();
        const int32 Frames=Track.Length();
        if (FMemory::Memcmp(Data,"RIFF",4)==0 || FMemory::Memcmp(Data,"OggS",4)==0) return TEXT("ist kein rohes PCM.");
        int32 Peak=0,Full=0,Seam=0;
        PeakAt=0;
        Step=0;
        for (int32 Side=0;Side<2;++Side)
        {
            double Sum=0.,Square=0.,Change=0.;
            int32 Last=Data[Side];
            for (int32 Frame=0;Frame<Frames;++Frame)
            {
                const int32 Now=Data[Frame*2+Side];
                const int32 Size=FMath::Abs(Now);
                const int32 Jump=FMath::Abs(Now-Last);
                if (Size>Peak)
                {
                    Peak=Size;
                    PeakAt=Frame;
                }
                if (Size>=32767) ++Full;
                Step=FMath::Max(Step,Jump);
                Sum+=double(Now);
                Square+=double(Now)*double(Now);
                Change+=double(Jump)*double(Jump);
                Last=Now;
            }
            Seam=FMath::Max(Seam,FMath::Abs(int32(Data[Side])-Last));
            const double Average=FMath::Sqrt(Square/double(Frames));
            if (Average<30.) return TEXT("hat einen stummen Kanal.");
            if (Average>16000. || Change>Square) return TEXT("enthaelt Rauschen oder ein falsches Format.");
            if (FMath::Abs(Sum/double(Frames))>1000.) return TEXT("hat einen Gleichanteil.");
        }
        if (Peak<1000) return TEXT("ist zu leise.");
        if (Full>Frames/500) return TEXT("ist uebersteuert.");
        if (Seam>Step+256) return TEXT("knackt an der Schleife.");
        Step=FMath::Max(Step,Seam);
        return nullptr;
    }

    static bool Matches(const int16* Out, int32 Frames, const FClawMusicTrack& Track, int32 From, float Goal)
    {
        const float Scale=Goal*Headroom;
        for (int32 Index=0;Index<Frames*2;++Index)
        {
            const int32 At=(From+Index/2)%Track.Length();
            const int32 Expected=Pack(float(Track.Samples[At*2+Index%2])*Scale);
            if (FMath::Abs(int32(Out[Index])-Expected)>1) return false;
        }
        return true;
    }

    // The share of a pure tone that is left under speech.
    static float LeftUnderSpeech(float Hz)
    {
        constexpr float Size=10000.f;
        const auto Track=MakeShared<FClawMusicTrack,ESPMode::ThreadSafe>();
        Track->Id=0;
        for (int32 Frame=0;Frame<Rate/10;++Frame)
        {
            const int16 Value=Pack(Size*FMath::Sin(2.f*UE_PI*Hz*float(Frame)/float(Rate)));
            Track->Samples.Add(Value);
            Track->Samples.Add(Value);
        }
        FClawMusicMix Mix;
        Mix.Add(Track);
        Mix.Voices[0].Fade=1.f;
        Mix.SetGoal(1.f,true);
        TArray<int16> Out;
        Out.SetNumZeroed(2048);
        for (int32 Done=0;Done<Rate;Done+=1024) Mix.Render(Out.GetData(),1024);
        int32 Peak=0;
        for (const int16 Sample:Out) Peak=FMath::Max(Peak,FMath::Abs(int32(Sample)));
        return float(Peak)/(Size*Headroom);
    }

    static bool PassesQueue(const FClawTrackPtr& Track, int32 From)
    {
        constexpr int32 Request=4096;
        FClawMusicMix Mix;
        Mix.Add(Track);
        Mix.Voices[0].Fade=1.f;
        Mix.Voices[0].At=From;
        USoundWaveProcedural* Wave=NewObject<USoundWaveProcedural>();
        Wave->SetSampleRate(uint32(Rate));
        Wave->NumChannels=2;
        Wave->OnSoundWaveProceduralUnderflow.BindLambda([&Mix](USoundWaveProcedural* Target,int32 Needed)
        {
            if (Target) Mix.Feed(*Target,Needed);
        });
        TArray<int16> Out;
        Out.SetNumZeroed(Request);
        bool bGood=true;
        int32 At=From;
        for (int32 Round=0;Round<8 && bGood;++Round)
        {
            const int32 Bytes=Wave->GeneratePCMData(reinterpret_cast<uint8*>(Out.GetData()),Request);
            const int32 Frames=Bytes/int32(FrameBytes);
            bGood=Frames>0 && Bytes%int32(FrameBytes)==0 && Frames*2<=Request && Matches(Out.GetData(),Frames,*Track,At,1.f);
            At=(At+Frames)%Track->Length();
        }
        Wave->OnSoundWaveProceduralUnderflow.Unbind();
        return bGood;
    }

    static bool TestAssets(FString& Problem)
    {
        FClawTrackPtr Before;
        int32 BeforeStep=0;
        TArray<int16> Out;
        Out.SetNumZeroed(2048);
        for (int32 Id=0;Id<UClawMusic::Count;++Id)
        {
            const auto Refuse=[&Problem,Id](const TCHAR* Text)
            {
                Problem=FString::Printf(TEXT("Musiktest: %s.pcm %s"),Names[Id],Text);
                return false;
            };
            const FClawTrackPtr Track=Read(PathOf(Id),Id);
            if (!Track.IsValid()) return Refuse(TEXT("fehlt oder ist unbrauchbar."));
            int32 PeakAt=0,Step=0;
            if (const TCHAR* Fault=Scan(*Track,PeakAt,Step)) return Refuse(Fault);
            for (const int32 From:{PeakAt,Track->Length()-1024})
            {
                if (!PassesQueue(Track,From)) return Refuse(TEXT("kommt nicht unveraendert durch die Tonwarteschlange."));
            }
            if (Before.IsValid())
            {
                FClawMusicMix Change;
                Change.Add(Before);
                Change.Voices[0].Fade=1.f;
                Change.Add(Track);
                const int32 Limit=int32(Headroom*UE_SQRT_2*float(FMath::Max(BeforeStep,Step)))+64;
                int32 Last[2]={};
                bool bSmooth=true;
                for (int32 Done=0;Done<FadeFrames+2048;Done+=1024)
                {
                    Change.Render(Out.GetData(),1024);
                    for (int32 Index=0;Index<2048;++Index)
                    {
                        const int32 Now=Out[Index];
                        const bool bFirst=Done==0 && Index<2;
                        bSmooth=bSmooth && FMath::Abs(Now)<32767 && (bFirst || FMath::Abs(Now-Last[Index%2])<=Limit);
                        Last[Index%2]=Now;
                    }
                }
                if (!bSmooth || Change.Tidy()!=1 || Change.Voices[0].Track!=Track || Change.Voices[0].Fade<1.f)
                {
                    return Refuse(TEXT("wird nicht sauber eingeblendet."));
                }
            }
            FClawMusicMix Mix;
            Mix.Add(Track);
            Mix.Voices[0].Fade=1.f;
            for (const float Goal:{Quiet,Duck,Quiet*Duck,0.f,1.f})
            {
                Mix.SetGoal(Goal);
                for (int32 Done=0;Done<Rate*2;Done+=1024) Mix.Render(Out.GetData(),1024);
                Mix.Voices[0].At=PeakAt;
                Mix.Render(Out.GetData(),1024);
                if (!Matches(Out.GetData(),1024,*Track,PeakAt,Goal) || Mix.IsSilent()!=(Goal<=0.f))
                {
                    return Refuse(TEXT("hat bei Pause, Sprache oder Stummschaltung den falschen Pegel."));
                }
            }
            UE_LOG(LogTemp,Display,TEXT("Clawtillery: music asset %s passed, %.1f s, largest step %d"),Names[Id],double(Track->Length())/double(Rate),Step);
            Before=Track;
            BeforeStep=Step;
        }
        return true;
    }
}

bool UClawMusic::SelfTest(FString& Problem)
{
    const auto Pass=[&Problem](bool bGood,const TCHAR* Text)
    {
        if (!bGood) Problem=FString(TEXT("Musiktest: "))+Text;
        return bGood;
    };
    for (int32 Id=0;Id<Count;++Id)
    {
        const FString Name=ClawTune::Names[Id];
        const FString Tail=FString(TEXT("/runtime/Music/"))+Name+TEXT(".pcm");
        if (!Pass(Find(Name)==Id && ClawTune::PathOf(Id).EndsWith(Tail),TEXT("Zuordnung der Musikstuecke ist falsch."))) return false;
    }
    const TCHAR* const Foreign[]={TEXT(""),TEXT("random"),TEXT("Harbor"),TEXT("../menu"),TEXT("menu.pcm")};
    for (const TCHAR* Name:Foreign)
    {
        if (!Pass(Find(Name)==0,TEXT("Unbekannte Namen muessen zum Menue fuehren."))) return false;
    }
    if (!Pass(ClawTune::Resolve(3,0u)==3 && ClawTune::Resolve(3,1u<<3)==0 && ClawTune::Resolve(3,(1u<<3)|1u)==INDEX_NONE
        && ClawTune::Resolve(INDEX_NONE,1u)==INDEX_NONE && !ClawTune::Read(ClawTune::PathOf(0)+TEXT(".missing"),0).IsValid(),
        TEXT("Ersatz fuer fehlende Musik ist falsch."))) return false;

    FClawMusicTrack Trim;
    Trim.Samples={10000,-10000,0,500};
    Trim.Id=1;
    ClawTune::TrimMenu(Trim);
    if (!Pass(Trim.Samples[0]==10000 && Trim.Samples[1]==-10000,TEXT("Kartenpegel hat sich geaendert."))) return false;
    Trim.Id=0;
    ClawTune::TrimMenu(Trim);
    if (!Pass(Trim.Samples[0]==19953 && Trim.Samples[1]==-19953 && Trim.Samples[2]==0,TEXT("Menuepegel muss +6 dB sein."))) return false;
    ClawTune::TrimMenu(Trim);
    if (!Pass(Trim.Samples[0]<=32760 && Trim.Samples[1]>=-32760,TEXT("Menuepegel uebersteuert."))) return false;

    const auto Make=[](int32 Id,int32 Frames)
    {
        const auto Track=MakeShared<FClawMusicTrack,ESPMode::ThreadSafe>();
        Track->Id=Id;
        for (int32 Frame=0;Frame<Frames;++Frame)
        {
            Track->Samples.Add(int16(1000*(Frame+1)));
            Track->Samples.Add(int16(-1000*(Frame+1)));
        }
        return Track;
    };
    FClawMusicMix Test;
    Test.Add(Make(0,5));
    Test.Voices[0].Fade=1.f;
    TArray<int16> Out;
    Out.SetNumZeroed(2048);
    Test.Render(Out.GetData(),3);
    Test.Render(Out.GetData()+6,9);
    bool bWrap=true;
    for (int32 Frame=0;Frame<12;++Frame)
    {
        const int32 Expected=FMath::RoundToInt(ClawTune::Headroom*1000.f*float(Frame%5+1));
        bWrap=bWrap && FMath::Abs(int32(Out[Frame*2])-Expected)<=1 && FMath::Abs(int32(Out[Frame*2+1])+Expected)<=1;
    }
    if (!Pass(bWrap,TEXT("Die Schleife ist nicht nahtlos."))) return false;

    const auto Run=[&Test,&Out](int32 Frames)
    {
        for (int32 Done=0;Done<Frames;Done+=1024) Test.Render(Out.GetData(),1024);
    };
    Test.Add(Make(1,7));
    Run(ClawTune::FadeFrames/2);
    const bool bHalf=Test.Tidy()==2 && FMath::Abs(Test.Voices[0].Fade-.5f)<.05f && FMath::Abs(Test.Voices[1].Fade-.5f)<.05f;
    const bool bTurn=!Test.Choose(5) && Test.Lead==1 && Test.Choose(0) && Test.Lead==0 && Test.Choose(1);
    Run(ClawTune::FadeFrames+2048);
    const bool bEnd=Test.Tidy()==1 && Test.Voices[0].Track->Id==1 && Test.Voices[0].Fade>=1.f;
    if (!Pass(bHalf && bTurn && bEnd,TEXT("Die Ueberblendung ist falsch."))) return false;

    Test.SetGoal(1.f,true);
    Run(ClawTune::Rate/2);
    const bool bUnder=Test.Speech>=1.f;
    Test.SetGoal(1.f);
    Run(ClawTune::Rate*2);
    const float Low=ClawTune::LeftUnderSpeech(100.f);
    const float Middle=ClawTune::LeftUnderSpeech(1000.f);
    const float High=ClawTune::LeftUnderSpeech(10000.f);
    const bool bRoom=Middle>.25f && Middle<.4f && Low>.5f && Low<.65f && High>.45f && High<.65f;
    if (!Pass(bUnder && Test.Speech<=0.f && bRoom,TEXT("Die Musik macht der Sprache nicht richtig Platz."))) return false;

    Test.SetGoal(0.f);
    Run(ClawTune::Rate);
    bool bMute=Test.IsSilent();
    for (const int16 Sample:Out) bMute=bMute && Sample==0;
    Test.Clear();
    if (!Pass(bMute && Test.Voices.IsEmpty(),TEXT("Die Musik verstummt nicht."))) return false;
    return !FParse::Param(FCommandLine::Get(),TEXT("ClawMusicAssets")) || ClawTune::TestAssets(Problem);
}
