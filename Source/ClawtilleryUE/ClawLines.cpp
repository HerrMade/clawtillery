#include "ClawLines.h"
#include "ClawCast.h"
#include "ClawTavern.h"
#include "ClawSpeech.h"
#include "Async/Async.h"
#include "Components/AudioComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "GenericPlatform/GenericPlatformFile.h"
#include "HAL/PlatformProcess.h"
#include "HAL/PlatformTime.h"
#include "Misc/Base64.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Misc/ScopeExit.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Templates/UniquePtr.h"
#include "Sound/SoundWaveProcedural.h"
#include "Decoders/VorbisAudioInfo.h"
#if __has_include("Interfaces/IAudioFormat.h")
#include "Interfaces/IAudioFormat.h"
#endif

#ifndef WITH_OGGVORBIS
#define WITH_OGGVORBIS 0
#endif

// Input and result of one line for the worker. It owns all its data and knows no engine object.
// The game thread reads the result only after bDone.
struct FClawLineJob
{
    struct FTake
    {
        FString Clip;
        float Tipsy=0.f;
        int32 Tone=0;
    };
    // Tried in this order until one can be heard.
    TArray<FTake> Takes;
    FString Score;
    bool bFace=false;
    std::atomic<bool> bCancelled{false};

    TArray<uint8> Pcm;
    TArray<FClawFace> Track;
    int32 First=0, Count=0;
    FClawSayCost Cost;
    bool bUsable=false;
    std::atomic<bool> bDone{false};
};

namespace ClawClip
{
    constexpr uint32 Rate=24000;
    constexpr uint32 MaxPcmBytes=Rate*2*15;
    constexpr int32 MaxChars=512*1024;

    // Estimated time from the mixer taking a block until it is heard.
    constexpr double Output=.08;
    // The source is stopped this long after its last sample, so a slow device cannot cut the end.
    constexpr double Margin=.35;
    // A line the mixer has not taken this long after Say() is dropped instead of being played late.
    constexpr double StartWithin=1.;
    static_assert(Margin>Output,"The source must outlive the audible voice");

    static double Seconds(int32 Bytes)
    {
        return double(Bytes/2)/double(Rate);
    }

    static bool Sounding(double Now, double TakenAt, int32 Bytes)
    {
        return TakenAt>0. && Now<TakenAt+Output+Seconds(Bytes);
    }

    // The engine loads the codec once and without a lock. This has to happen on the game thread
    // before a worker decodes.
    static void LoadDecoder()
    {
        check(IsInGameThread());
#if WITH_OGGVORBIS
        LoadVorbisLibraries();
#endif
    }

    static bool Decode(const FString& Clip, TArray<uint8>& Pcm)
    {
#if WITH_OGGVORBIS
        TArray<uint8> Ogg;
        if (Clip.IsEmpty() || Clip.Len()>MaxChars || !FBase64::Decode(Clip,Ogg) || Ogg.Num()<64) return false;
        FVorbisAudioInfo Decoder;
        FSoundQualityInfo Info{};
        if (!Decoder.ReadCompressedInfo(Ogg.GetData(),uint32(Ogg.Num()),&Info)) return false;
        if (Info.NumChannels!=1 || Info.SampleRate!=Rate) return false;
        if (Info.SampleDataSize==0 || Info.SampleDataSize>MaxPcmBytes || Info.SampleDataSize%2!=0) return false;
        Pcm.SetNumZeroed(int32(Info.SampleDataSize));
        Decoder.ExpandFile(Pcm.GetData(),&Info);
        return true;
#else
        return false;
#endif
    }
}

const TCHAR* const FClawFace::Keys[FClawFace::Count]={TEXT("open"),TEXT("wide"),TEXT("round"),TEXT("press"),TEXT("loud"),TEXT("accent")};

namespace ClawClip
{
    // One facial key every 10 ms.
    constexpr int32 Hop=240;
    // Output latency of the mixer, less the simulation round trip and the frame
    // that the face needs to reach the screen. Counts from the block itself, not from
    // the game frame that noticed it.
    constexpr double Lag=.03;
    // Quieter than this, about -60 dBFS, is silence in any recording.
    constexpr int32 Faint=32;
    // Keys kept around the audible part for soft consonants and the decay.
    constexpr int32 LeadKeys=2;
    constexpr int32 TailKeys=6;

    static int32 SampleAt(const TArray<uint8>& Pcm, int32 I)
    {
        return int16(uint16(Pcm[2*I]|(Pcm[2*I+1]<<8)));
    }

    // Finds the part without silent padding. It starts on a whole facial key, so the
    // measured track can be cropped with it. False if nothing can be heard.
    static bool Audible(const TArray<uint8>& Pcm, int32& First, int32& Count)
    {
        const int32 Samples=Pcm.Num()/2;
        int32 Loudest=0;
        for (int32 I=0;I<Samples;++I) Loudest=FMath::Max(Loudest,FMath::Abs(SampleAt(Pcm,I)));
        if (Loudest<Faint) return false;
        const int32 Floor=FMath::Max(Loudest/256,Faint);
        int32 Begin=0,End=Samples-1;
        while (FMath::Abs(SampleAt(Pcm,Begin))<Floor) ++Begin;
        while (FMath::Abs(SampleAt(Pcm,End))<Floor) --End;
        First=FMath::Max(Begin/Hop-LeadKeys,0)*Hop;
        Count=FMath::Min((End/Hop+1+TailKeys)*Hop,Samples)-First;
        return true;
    }

    static void Crop(TArray<FClawFace>& Track, int32 First, int32 Count)
    {
        Track.RemoveAt(0,FMath::Min(First/Hop,Track.Num()));
        Track.SetNum(FMath::Min((Count+Hop-1)/Hop,Track.Num()));
    }

    // The mixer pulls large blocks, too coarse for lips. Run a clock from the first
    // block, but never beyond the audio that has actually been taken.
    static double SlotAt(double Now, double TakenAt, int32 TakenBytes)
    {
        return FMath::Min(Now-TakenAt-Lag,Seconds(TakenBytes))*double(Rate)/double(Hop);
    }

    // The last key may be shorter than a whole hop. The clock stops inside it, so the end
    // is taken from the queued sound and not from the number of keys.
    static bool Spoken(double Slot, int32 Bytes)
    {
        return Slot+1.e-6>=Seconds(Bytes)*double(Rate)/double(Hop);
    }

    // Checks the timing rules on a pattern in memory. Nothing is played.
    static const TCHAR* TimingFault()
    {
        constexpr int32 AllKeys=100;
        constexpr int32 FromKey=20;
        constexpr int32 ToKey=50;
        TArray<uint8> Pcm;
        Pcm.SetNumZeroed(2*AllKeys*Hop);
        int32 First=0,Count=0;
        if (Audible(Pcm,First,Count)) return TEXT("Stimmprobe: Eine stumme Aufnahme gilt als hoerbar.");
        for (int32 I=FromKey*Hop;I<ToKey*Hop;++I) Pcm[2*I+1]=32;
        if (!Audible(Pcm,First,Count) || First!=(FromKey-LeadKeys)*Hop || Count!=(ToKey-FromKey+LeadKeys+TailKeys)*Hop)
        {
            return TEXT("Stimmprobe: Anfang oder Ende des hoerbaren Tons wird falsch erkannt.");
        }
        TArray<FClawFace> Track;
        Track.SetNum(AllKeys);
        Track[FromKey].Value[FClawFace::Open]=1.f;
        Crop(Track,First,Count);
        if (Track.Num()!=Count/Hop || Track[LeadKeys].Value[FClawFace::Open]!=1.f)
        {
            return TEXT("Stimmprobe: Die Lippenspur passt nicht zum gekuerzten Ton.");
        }
        for (int32 I=0;I<AllKeys*Hop;++I) Pcm[2*I+1]=32;
        if (!Audible(Pcm,First,Count) || First!=0 || Count!=AllKeys*Hop)
        {
            return TEXT("Stimmprobe: Eine Aufnahme ohne Stille wird gekuerzt.");
        }
        constexpr double Start=100.;
        const int32 OneSecond=int32(2*Rate);
        if (SlotAt(Start,Start,OneSecond)>=0.
            || !FMath::IsNearlyEqual(SlotAt(Start+Lag+.1,Start,OneSecond),10.,1.e-6)
            || !FMath::IsNearlyEqual(SlotAt(Start+Lag+5.,Start,2*24*Hop),24.,1.e-6))
        {
            return TEXT("Stimmprobe: Die Lippenuhr folgt nicht dem abgeholten Ton.");
        }
        constexpr int32 Uneven=2*(24*Hop+Hop/2);
        if (Spoken(SlotAt(Start+Lag+.2,Start,Uneven),Uneven) || !Spoken(SlotAt(Start+Lag+5.,Start,Uneven),Uneven))
        {
            return TEXT("Stimmprobe: Das Gesicht spricht nach dem letzten Ton weiter.");
        }
        if (Sounding(Start,0.,OneSecond) || !Sounding(Start,Start,OneSecond)
            || !Sounding(Start+1.,Start,OneSecond) || Sounding(Start+1.+2.*Output,Start,OneSecond))
        {
            return TEXT("Stimmprobe: Die Sprechdauer beginnt oder endet falsch.");
        }
        return nullptr;
    }

    // Band-pass with unit peak gain, run once over a clip.
    struct FBand
    {
        float B0=0.f,A1=0.f,A2=0.f,X1=0.f,X2=0.f,Y1=0.f,Y2=0.f;
        FBand(float Hz, float Q)
        {
            const float Angle=2.f*UE_PI*Hz/float(Rate);
            const float Alpha=FMath::Sin(Angle)/(2.f*Q);
            B0=Alpha/(1.f+Alpha);
            A1=-2.f*FMath::Cos(Angle)/(1.f+Alpha);
            A2=(1.f-Alpha)/(1.f+Alpha);
        }
        float Power(float Sample)
        {
            const float Result=B0*(Sample-X2)-A1*Y1-A2*Y2;
            X2=X1;X1=Sample;
            Y2=Y1;Y1=Result;
            return Result*Result;
        }
    };

    // Reads the decoded recording only. Nothing here feeds back into playback.
    static void Measure(const TArray<uint8>& Pcm, TArray<FClawFace>& Track)
    {
        struct FSlice { float Level=0.f,Low=0.f,Mid=0.f,High=0.f,Hiss=0.f; };
        constexpr float Tiny=1.e-5f;
        const int32 Samples=Pcm.Num()/2;
        const int32 Frames=(Samples+Hop-1)/Hop;
        Track.Reset();
        if (Frames<=0) return;
        TArray<FSlice> Slices;
        Slices.SetNum(Frames);
        // Closed or rounded vowels, open vowels, spread vowels and sibilants.
        FBand BandLow(380.f,.8f),BandMid(950.f,1.f),BandHigh(2400.f,1.1f),BandHiss(6500.f,.8f);
        for (int32 I=0;I<Samples;++I)
        {
            const int16 Word=int16(uint16(Pcm[2*I]|(Pcm[2*I+1]<<8)));
            const float Sample=float(Word)/32768.f;
            FSlice& Slice=Slices[I/Hop];
            Slice.Level+=Sample*Sample;
            Slice.Low+=BandLow.Power(Sample);
            Slice.Mid+=BandMid.Power(Sample);
            Slice.High+=BandHigh.Power(Sample);
            Slice.Hiss+=BandHiss.Power(Sample);
        }
        FSlice Mean;
        TArray<float> Sorted;
        Sorted.Reserve(Frames);
        for (FSlice& Slice:Slices)
        {
            for (float* Band:{&Slice.Level,&Slice.Low,&Slice.Mid,&Slice.High,&Slice.Hiss}) *Band=FMath::Sqrt(*Band/float(Hop));
            Mean.Low+=Slice.Low/float(Frames);
            Mean.Mid+=Slice.Mid/float(Frames);
            Mean.High+=Slice.High/float(Frames);
            Sorted.Add(Slice.Level);
        }
        Sorted.Sort();
        // Close to the loudest syllable, but a single click cannot set the scale.
        const float Peak=FMath::Max(Sorted[(Frames-1)*19/20],.01f);

        TArray<FClawFace> Keyed;
        Keyed.SetNum(Frames);
        for (int32 I=0;I<Frames;++I)
        {
            const FSlice& Slice=Slices[I];
            const float Level=Slice.Level/Peak;
            float Near=0.f,Slow=0.f;
            for (int32 J=-12;J<=12;++J)
            {
                const float Other=Slices[FMath::Clamp(I+J,0,Frames-1)].Level/Peak;
                Slow+=Other/25.f;
                if (FMath::Abs(J)<=8) Near=FMath::Max(Near,Other);
            }
            // Relative to the speaker's own average spectrum, so all banks share one scale.
            const float Low=Slice.Low/(Mean.Low+Tiny);
            const float Mid=Slice.Mid/(Mean.Mid+Tiny);
            const float High=Slice.High/(Mean.High+Tiny);
            const float Sum=Low+Mid+High+Tiny;
            const float LowPower=FMath::Square(Slice.Low);
            const float Tone=LowPower+FMath::Square(Slice.Mid)+FMath::Square(Slice.High)+Tiny*Tiny;
            const float Noise=FMath::Square(Slice.Hiss);
            const float Hiss=FMath::SmoothStep(.3f,.65f,Noise/(Tone+Noise))*FMath::SmoothStep(.02f,.1f,Level);
            const float Drive=FMath::SmoothStep(.05f,.85f,Level)*(1.f-Hiss);
            const float Rounded=(1.f-FMath::SmoothStep(.12f,.3f,High/Sum))*FMath::SmoothStep(.28f,.5f,Low/Sum);
            // A soft hum without upper formants is m or n. A short gap beside a loud sound is a stop.
            const float Murmur=FMath::SmoothStep(.78f,.9f,LowPower/Tone)*(1.f-FMath::SmoothStep(.35f,.7f,Level));
            const float Closure=FMath::SmoothStep(.2f,.5f,Near)*(1.f-FMath::SmoothStep(.08f,.3f,Level/(Near+Tiny)))*(1.f-Hiss);
            float* Out=Keyed[I].Value;
            Out[FClawFace::Open]=Drive*(.4f+.6f*FMath::SmoothStep(.22f,.5f,Mid/Sum))*(1.f-.25f*Rounded)*(1.f-.8f*Murmur)+.1f*Hiss;
            Out[FClawFace::Wide]=FMath::Max(Drive*FMath::SmoothStep(.38f,.6f,High/Sum),.6f*Hiss);
            Out[FClawFace::Round]=Drive*Rounded;
            Out[FClawFace::Press]=FMath::Max(Closure,.8f*Murmur*FMath::SmoothStep(.05f,.2f,Level));
            Out[FClawFace::Loud]=FMath::SmoothStep(.5f,1.1f,Level);
            Out[FClawFace::Accent]=FMath::SmoothStep(.06f,.4f,Level-Slow)*(1.f-Hiss);
        }
        // Lips keep their quick closures. Stress also moves head, brows and ears,
        // so it is eased over a syllable.
        Track.SetNum(Frames);
        for (int32 I=0;I<Frames;++I)
        {
            for (int32 K=0;K<FClawFace::Count;++K)
            {
                const int32 Reach=K>=FClawFace::Loud?5:1;
                float Total=0.f,Weights=0.f;
                for (int32 J=-Reach;J<=Reach;++J)
                {
                    const float Weight=float(Reach+1-FMath::Abs(J));
                    Total+=Weight*Keyed[FMath::Clamp(I+J,0,Frames-1)].Value[K];
                    Weights+=Weight;
                }
                Track[I].Value[K]=FMath::Clamp(Total/Weights,0.f,1.f);
            }
        }
    }

    // Runs on a worker and touches nothing but the job.
    static void Prepare(FClawLineJob& Job)
    {
        const double Began=FPlatformTime::Seconds();
        for (const FClawLineJob::FTake& Take:Job.Takes)
        {
            if (Job.bCancelled.load()) return;
            Job.Pcm.Reset();
            const double DecodeStart=FPlatformTime::Seconds();
            const bool bDecoded=Decode(Take.Clip,Job.Pcm);
            Job.Cost.Decode+=(FPlatformTime::Seconds()-DecodeStart)*1000.;
            if (!bDecoded)
            {
                UE_LOG(LogTemp,Warning,TEXT("Clawtillery: voice clip rejected (WITH_OGGVORBIS=%d)"),int32(WITH_OGGVORBIS));
                continue;
            }
            if (Job.bCancelled.load()) return;
            TArray<float> SourceMs;
            ClawTavern::Perform(Job.Pcm,Take.Tipsy,Take.Tone,&SourceMs);
            if (!Audible(Job.Pcm,Job.First,Job.Count)) continue;
            if (Job.bFace)
            {
                const double FaceStart=FPlatformTime::Seconds();
                Measure(Job.Pcm,Job.Track);
                ClawSpeech::Shape(Job.Track,Job.Score,SourceMs);
                Crop(Job.Track,Job.First,Job.Count);
                Job.Cost.Face=(FPlatformTime::Seconds()-FaceStart)*1000.;
            }
            Job.bUsable=true;
            break;
        }
        Job.Cost.Total=(FPlatformTime::Seconds()-Began)*1000.;
    }
}

namespace ClawClip
{
    constexpr int64 MaxBankBytes=16*1024*1024;
    constexpr int32 Voices=4;
    constexpr int32 Examples=2;
    static constexpr auto& Banks=ClawCast::Clips;

    static int32 NextExample(TMap<FString,int32>& Turns, const FString& Bank, int32 Voice)
    {
        int32& Turn=Turns.FindOrAdd(FString::Printf(TEXT("%s:%d"),*Bank,Voice));
        const int32 Slot=Turn;
        Turn=(Turn+1)%Examples;
        return Slot;
    }

    static bool LoadExamples(const FString& Bank, TArray<FString>& Clips)
    {
        Clips.Reset();
        const TCHAR* Known=nullptr;
        for (const TCHAR* Name:Banks)
        {
            if (Bank.Equals(Name,ESearchCase::CaseSensitive)) Known=Name;
        }
        if (!Known) return false;
        const FString Root=FPaths::ConvertRelativePathToFull(FPaths::ProjectDir()/TEXT("runtime"));
        const FString BankPath=Root/TEXT("core")/FString::Printf(TEXT("voices-%s-combat.js"),Known);
        TArray<uint8> Bytes;
        {
            TUniquePtr<IFileHandle> File(IPlatformFile::GetPlatformPhysical().OpenRead(*BankPath));
            if (!File) return false;
            const int64 FileBytes=File->Size();
            if (FileBytes<=0 || FileBytes>MaxBankBytes) return false;
            Bytes.SetNumUninitialized(int32(FileBytes));
            if (!File->Read(Bytes.GetData(),FileBytes)) return false;
        }
        FString Text;
        FFileHelper::BufferToString(Text,Bytes.GetData(),Bytes.Num());
        int32 First=INDEX_NONE,Last=INDEX_NONE;
        if (!Text.FindChar(TEXT('{'),First) || !Text.FindLastChar(TEXT('}'),Last) || Last<=First) return false;
        TSharedPtr<FJsonObject> Object;
        if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text.Mid(First,Last-First+1)),Object) || !Object.IsValid()) return false;
        Clips.SetNum(Voices*Examples);
        bool bFound=false;
        for (int32 Voice=0;Voice<Voices;++Voice)
        {
            for (int32 Slot=0;Slot<Examples;++Slot)
            {
                FString Clip;
                const int32 Index=ClawCast::Index(Bank);
                const bool bRole=Index%ClawCast::PerLanguage>=4;
                // Roles record one signature per timbre and share the other lines.
                const int32 Take=bRole && Slot==0 ? 30 : Bank==TEXT("endry") ? 6+Slot : Slot;
                if (!Object->TryGetStringField(FString::Printf(TEXT("v%d_%d"),bRole && Slot>0?0:Voice,Take),Clip)) continue;
                if (Clip.IsEmpty() || Clip.Len()>MaxChars) continue;
                Clips[Voice*Examples+Slot]=MoveTemp(Clip);
                bFound=true;
            }
        }
        if (!bFound) Clips.Reset();
        return bFound;
    }
}

int32 UClawLineWave::GeneratePCMData(uint8* PCMData, const int32 SamplesNeeded)
{
    const int32 Queued=GetAvailableAudioByteCount();
    const int32 Written=Super::GeneratePCMData(PCMData,SamplesNeeded);
    if (TakenAt.load()<=0. && GetAvailableAudioByteCount()<Queued) TakenAt.store(FPlatformTime::Seconds());
    return Written;
}

UClawLines::UClawLines()
{
    PrimaryComponentTick.bCanEverTick=true;
    PrimaryComponentTick.bStartWithTickEnabled=false;
    PrimaryComponentTick.bTickEvenWhenPaused=true;
}

UClawLines* UClawLines::For(AActor* Actor)
{
    if (UClawLines* Found=Actor->FindComponentByClass<UClawLines>()) return Found;
    UClawLines* Made=NewObject<UClawLines>(Actor);
    Actor->AddInstanceComponent(Made);
    Made->RegisterComponent();
    return Made;
}

FString UClawLines::KnownBank(const FString& Name)
{
    if (Name.Equals(TEXT("off"),ESearchCase::IgnoreCase)) return TEXT("off");
    for (const TCHAR* Bank:ClawClip::Banks)
    {
        if (Name.Equals(Bank,ESearchCase::IgnoreCase)) return Bank;
    }
    return FString();
}

FString UClawLines::Choice(bool bMuted, const FString& Preferred)
{
    const TCHAR* Args=FCommandLine::Get();
    if (bMuted || FParse::Param(Args,TEXT("NoSound"))) return TEXT("off");
    FString Wanted;
    const bool bArgument=FParse::Value(Args,TEXT("ClawVoice="),Wanted);
    const FString Bank=KnownBank(bArgument?Wanted:Preferred);
    if (!Bank.IsEmpty()) return Bank;
    if (bArgument) UE_LOG(LogTemp,Warning,TEXT("Clawtillery: unknown -ClawVoice value, voices are off"));
    return TEXT("off");
}

bool UClawLines::Analyse(const FString& Clip, TArray<FClawFace>& Track)
{
    static_assert(ClawClip::Hop*FClawFace::KeysPerSecond==int32(ClawClip::Rate),"KeysPerSecond must match the measured key spacing");
    Track.Reset();
    TArray<uint8> Pcm;
    int32 First=0,Count=0;
    ClawClip::LoadDecoder();
    if (!ClawClip::Decode(Clip,Pcm) || !ClawClip::Audible(Pcm,First,Count)) return false;
    ClawClip::Measure(Pcm,Track);
    return !Track.IsEmpty();
}

void UClawLines::SetVolume(float Share)
{
    Share=FMath::Clamp(Share,0.f,1.f);
    if (Share==Volume) return;
    Volume=Share;
    if (IsValid(Speaker.Get())) Speaker->SetVolumeMultiplier(Share);
}

void UClawLines::Say(const FString& Clip, int32 CatId, float Tipsy, int32 Tone, const FString& Score, const FString& Caption)
{
    const double Began=FPlatformTime::Seconds();
    Cost=FClawSayCost();
    ON_SCOPE_EXIT { Cost.Total=(FPlatformTime::Seconds()-Began)*1000.; };
    UWorld* World=GetWorld();
    Expire();
    const bool bTextOnly=Volume<=0.f && !Caption.IsEmpty();
    if (!World || (!bTextOnly && !World->GetAudioDeviceRaw())) return;
    if (StopAt>0.)
    {
        // A line that is starting or audible is never cut. Its silent margin gives way.
        if (HeardAt<=0. || HasDialogue()) return;
        Silence();
    }
    const auto Next=MakeShared<FClawLineJob,ESPMode::ThreadSafe>();
    Next->Takes.Add(FClawLineJob::FTake{Clip,Tipsy,Tone});
    Next->Score=Score;
    Order(Next,CatId,Caption);
}

// Accepts a line. From here on it holds the place, although nothing can be heard or read yet.
void UClawLines::Order(const TSharedRef<FClawLineJob,ESPMode::ThreadSafe>& Next, int32 CatId, const FString& Caption)
{
    Next->bFace=CatId>=0;
    Job=Next;
    // A zero-gain sound can be culled by the mixer. Keep the same line
    // duration, subtitle and mouth track without creating an audio source.
    bSilentLine=Volume<=0.f && !Caption.IsEmpty();
    CurrentSubtitle=Caption.Left(96);
    TalkingCat=CatId;
    StopAt=FPlatformTime::Seconds()+ClawClip::StartWithin;
    SetComponentTickEnabled(true);
    Dispatch();
}

void UClawLines::Dispatch()
{
    if (!Job.IsValid() || Running.IsValid()) return;
    ClawClip::LoadDecoder();
    Running=Job;
    Async(EAsyncExecution::ThreadPool,[Task=Job]()
    {
        ClawClip::Prepare(*Task);
        Task->bDone.store(true,std::memory_order_release);
    });
}

// Gives the finished line to the mixer. Everything that touches the engine happens here, on the game thread.
void UClawLines::HandOver()
{
    const TSharedPtr<FClawLineJob,ESPMode::ThreadSafe> Ready=MoveTemp(Job);
    WorkerCost=Ready->Cost;
    WorkerPeakMs=FMath::Max(WorkerPeakMs,WorkerCost.Total);
    if (!Ready->bUsable)
    {
        Silence();
        return;
    }
    // Measured before playback starts, so the analysis cannot delay the face.
    FaceTrack=MoveTemp(Ready->Track);
    QueuedBytes=2*Ready->Count;
    if (bSilentLine)
    {
        HeardAt=FPlatformTime::Seconds();
        StopAt=HeardAt+ClawClip::Seconds(QueuedBytes)+ClawClip::Margin;
        return;
    }
    if (!IsValid(Speaker.Get()))
    {
        Speaker=NewObject<UAudioComponent>(GetOwner());
        Speaker->SetAutoActivate(false);
        Speaker->bAutoDestroy=false;
        Speaker->bAllowSpatialization=false;
        Speaker->bIsUISound=true;
        Speaker->RegisterComponent();
    }
    Wave=NewObject<UClawLineWave>(this);
    Wave->SetSampleRate(ClawClip::Rate);
    Wave->NumChannels=1;
    Wave->Duration=10000.f;
    Wave->QueueAudio(Ready->Pcm.GetData()+2*Ready->First,QueuedBytes);
    Speaker->SetVolumeMultiplier(Volume);
    Speaker->SetSound(Wave.Get());
    Speaker->Play();
    constexpr int32 PerMs=int32(ClawClip::Rate)/1000;
    UE_LOG(LogTemp,Verbose,TEXT("Clawtillery: voice queued from %d ms for %d ms, recording has %d ms, prepared in %.1f ms"),
        Ready->First/PerMs,Ready->Count/PerMs,Ready->Pcm.Num()/2/PerMs,WorkerCost.Total);
}

void UClawLines::Preview(const FString& Bank, int32 Voice, bool bTipsy)
{
    Silence();
    const FString Known=KnownBank(Bank);
    if (Voice<0 || Voice>=ClawClip::Voices || Known.IsEmpty() || Known==TEXT("off")) return;
    if (Choice(false,Known)==TEXT("off")) return;
    UWorld* World=GetWorld();
    if (!World || !World->GetAudioDeviceRaw()) return;
    const TArray<FString>* Clips=PreviewBanks.Find(Known);
    if (!Clips)
    {
        TArray<FString> Loaded;
        if (!ClawClip::LoadExamples(Known,Loaded))
        {
            UE_LOG(LogTemp,Warning,TEXT("Clawtillery: voice bank %s has no usable preview"),*Known);
            return;
        }
        Clips=&PreviewBanks.Add(Known,MoveTemp(Loaded));
    }
    const int32 Start=ClawClip::NextExample(PreviewTurns,Known,Voice);
    // The worker takes the next example if one cannot be used.
    const auto Next=MakeShared<FClawLineJob,ESPMode::ThreadSafe>();
    for (int32 Step=0;Step<ClawClip::Examples;++Step)
    {
        const FString& Clip=(*Clips)[Voice*ClawClip::Examples+(Start+Step)%ClawClip::Examples];
        const int32 Index=ClawCast::Index(Known);
        const bool bShared=Index%ClawCast::PerLanguage>=4 && (Start+Step)%ClawClip::Examples!=0;
        if (!Clip.IsEmpty()) Next->Takes.Add(FClawLineJob::FTake{Clip,bTipsy && !ClawCast::Banks[Index].bSafe?1.f:0.f,bShared?Voice:0});
    }
    if (!Next->Takes.IsEmpty()) Order(Next,INDEX_NONE,FString());
}

bool UClawLines::SelfTest(FString& Problem,AActor* ProbeOwner)
{
    static const TCHAR* const Refused[]={TEXT("off"),TEXT("AT"),TEXT("../at"),TEXT("")};
    TArray<FString> Clips;
    TArray<FClawFace> Track;
    TMap<FString,int32> Turns;
    if (!ClawSpeech::Test()) {Problem=TEXT("Stimmtest Mundformen");return false;}
    if (!ClawTavern::SelfTest()) {Problem=TEXT("Stimmtest: Kneipenmodus");return false;}
    if (const TCHAR* Fault=ClawClip::TimingFault())
    {
        Problem=Fault;
        return false;
    }
    for (int32 Pass=0;Pass<2*ClawClip::Examples;++Pass)
    {
        for (const TCHAR* Name:ClawClip::Banks)
        {
            for (int32 Voice=0;Voice<ClawClip::Voices;++Voice)
            {
                if (ClawClip::NextExample(Turns,Name,Voice)!=Pass%ClawClip::Examples)
                {
                    Problem=TEXT("Stimmprobe: Die Beispiele wechseln nicht je Sprachbank und Stimme.");
                    return false;
                }
            }
        }
    }
    for (const TCHAR* Name:Refused)
    {
        if (ClawClip::LoadExamples(Name,Clips))
        {
            Problem=FString::Printf(TEXT("Stimmprobe: Die Sprachbank '%s' wurde nicht abgewiesen."),Name);
            return false;
        }
    }
    for (const TCHAR* Name:ClawClip::Banks)
    {
        if (!KnownBank(FString(Name).ToUpper()).Equals(Name,ESearchCase::CaseSensitive))
        {
            Problem=FString::Printf(TEXT("Stimmprobe: Die Sprachbank '%s' wird in anderer Schreibweise nicht erkannt."),Name);
            return false;
        }
        if (!ClawClip::LoadExamples(Name,Clips))
        {
            Problem=FString::Printf(TEXT("Stimmprobe: Die Sprachbank '%s' fehlt oder ist nicht lesbar."),Name);
            return false;
        }
        for (int32 I=0;I<Clips.Num();++I)
        {
            if (!Analyse(Clips[I],Track))
            {
                Problem=FString::Printf(TEXT("Stimmprobe: Sprachclip v%d_%d in '%s' fehlt oder ist nicht dekodierbar und messbar."),I/ClawClip::Examples,I%ClawClip::Examples,Name);
                return false;
            }
        }
    }
    if (ProbeOwner)
    {
        UClawLines* Line=For(ProbeOwner);
        Line->SetVolume(0.f);
        if (Clips.IsEmpty()) { Problem=TEXT("Stummtest ohne Clip"); return false; }
        // Only this test waits for the worker. The game asks once per frame.
        const auto Finish=[Line]()
        {
            const double Until=FPlatformTime::Seconds()+10.;
            if (Line->Job.IsValid()) Line->StopAt=Until;
            while (Line->Job.IsValid())
            {
                FPlatformProcess::Sleep(.001f);
                Line->Expire();
            }
        };
        Line->Say(Clips[0],3,0.f,0,FString(),TEXT("Test"));
        const bool bPending=Line->Job.IsValid() && !Line->HasDialogue() && !Line->IsSpeaking() && !Line->IsImminent()
            && Line->Cost.Decode==0. && Line->Cost.Face==0.;
        // The accepted line keeps its place while it is prepared.
        Line->Say(Clips[1],5,0.f,0,FString(),TEXT("Zu frueh"));
        Finish();
        if (!bPending || Line->WorkerCost.Decode<=0. || Line->WorkerCost.Face<=0.)
        {
            Problem=TEXT("Stimmprobe: Die Aufnahme wird nicht neben dem Spiel vorbereitet.");
            return false;
        }
        const bool bStarted=Line->HasDialogue() && !Line->IsSpeaking() && Line->CurrentSpeaker()==3
            && Line->CurrentSubtitle==TEXT("Test") && !Line->Wave && !Line->Speaker;
        Line->HeardAt-=.20;
        FClawFace Face;
        int32 Id=INDEX_NONE;
        const bool bTimed=Line->Articulate(Id,Face) && Id==3;
        Line->StopAt=FPlatformTime::Seconds()-.01;
        Line->Expire();
        if (!bStarted || !bTimed || Line->HasDialogue() || !Line->CurrentSubtitle.IsEmpty()
            || Line->Articulate(Id,Face) || Line->CurrentSpeaker()!=INDEX_NONE)
        {
            Problem=TEXT("Stummtest: Untertitel und Mimik bei Lautstaerke null");
            return false;
        }

        // A dropped line never returns, and a newer one waits for the only task.
        TSharedPtr<FClawLineJob,ESPMode::ThreadSafe> Blocker=MakeShared<FClawLineJob,ESPMode::ThreadSafe>();
        Line->Running=Blocker;
        Line->Say(Clips[0],3,0.f,0,FString(),TEXT("Alt"));
        const TSharedPtr<FClawLineJob,ESPMode::ThreadSafe> Old=Line->Job;
        Line->Silence();
        const bool bDropped=Old.IsValid() && Old->bCancelled.load() && !Line->Job.IsValid()
            && Line->StopAt<=0. && Line->CurrentSubtitle.IsEmpty() && Line->CurrentSpeaker()==INDEX_NONE;
        Line->Say(Clips[1],5,0.f,0,FString(),TEXT("Neu"));
        Line->Expire();
        const bool bWaits=Line->Job.IsValid() && Line->Running.Pin()==Blocker;
        Old->bDone.store(true);
        Blocker.Reset();
        Finish();
        FClawLineJob Direct;
        Direct.Takes.Add(FClawLineJob::FTake{Clips[1]});
        Direct.bFace=true;
        ClawClip::Prepare(Direct);
        const bool bCurrent=Direct.bUsable && Line->HasDialogue() && Line->CurrentSpeaker()==5 && Line->CurrentSubtitle==TEXT("Neu")
            && Line->QueuedBytes==2*Direct.Count && Line->FaceTrack.Num()==Direct.Track.Num();
        Line->Silence();
        if (!bDropped || !bWaits || !bCurrent)
        {
            Problem=TEXT("Stimmprobe: Ein verworfener Satz kommt zurueck oder verdraengt den neuen.");
            return false;
        }

        // A line that is not ready in time is dropped, not played late.
        Line->Say(Clips[0],3,0.f,0,FString(),TEXT("Spaet"));
        Line->Volume=1.f;
        const bool bLowered=Line->IsImminent();
        Line->StopAt=FPlatformTime::Seconds()-.01;
        Line->Expire();
        const bool bLate=bLowered && !Line->IsImminent() && !Line->Job.IsValid() && Line->StopAt<=0. && Line->CurrentSubtitle.IsEmpty();
        Line->Volume=0.f;
        // An unusable recording frees the place, or the next example is taken.
        Line->Say(TEXT("kaputt"),3,0.f,0,FString(),TEXT("Kaputt"));
        Finish();
        const bool bRefused=Line->StopAt<=0. && Line->CurrentSubtitle.IsEmpty() && Line->CurrentSpeaker()==INDEX_NONE;
        const auto Spare=MakeShared<FClawLineJob,ESPMode::ThreadSafe>();
        Spare->Takes.Add(FClawLineJob::FTake{TEXT("kaputt")});
        Spare->Takes.Add(FClawLineJob::FTake{Clips[0]});
        Line->Order(Spare,3,TEXT("Ersatz"));
        Finish();
        const bool bSpare=Line->HasDialogue() && Line->CurrentSubtitle==TEXT("Ersatz");
        Line->Silence();
        if (!bLate || !bRefused || !bSpare)
        {
            Problem=TEXT("Stimmprobe: Verspaetete oder unbrauchbare Aufnahmen werden falsch behandelt.");
            return false;
        }
    }
    return true;
}

void UClawLines::Listen()
{
    // The queue first shrinks when the mixer really pulls the recording. A line
    // that is refused or never starts therefore never moves a face.
    if (StopAt<=0. || HeardAt>0. || !IsValid(Wave.Get())) return;
    HeardAt=Wave->TakenAt.load();
    if (HeardAt<=0.) return;
    UE_LOG(LogTemp,Verbose,TEXT("Clawtillery: voice taken by the mixer after %.0f ms"),1000.*(HeardAt-StopAt+ClawClip::StartWithin));
    if (++HeardLines==1) FirstHeardAt=HeardAt;
    LongestWait=FMath::Max(LongestWait,HeardAt-StopAt+ClawClip::StartWithin);
    StopAt=HeardAt+ClawClip::Seconds(QueuedBytes)+ClawClip::Margin;
}

void UClawLines::Expire()
{
    Listen();
    if (StopAt<=0.) return;
    const bool bOver=FPlatformTime::Seconds()>=StopAt;
    if (Job.IsValid() && !bOver)
    {
        Dispatch();
        if (Job->bDone.load(std::memory_order_acquire)) HandOver();
        return;
    }
    // The engine may also refuse or end the source itself.
    if (bOver || (!bSilentLine && (!IsValid(Speaker.Get()) || !Speaker->IsPlaying()))) Silence();
}

bool UClawLines::IsSpeaking() const
{
    if (StopAt<=0. || !IsValid(Wave.Get()) || !IsValid(Speaker.Get()) || !Speaker->IsPlaying()) return false;
    return ClawClip::Sounding(FPlatformTime::Seconds(),Wave->TakenAt.load(),QueuedBytes);
}

bool UClawLines::HasDialogue() const
{
    if (bSilentLine)
        return StopAt>0. && ClawClip::Sounding(FPlatformTime::Seconds(),HeardAt,QueuedBytes);
    return IsSpeaking();
}

bool UClawLines::Articulate(int32& CatId, FClawFace& Face)
{
    Listen();
    if (StopAt<=0. || HeardAt<=0. || TalkingCat<0 || FaceTrack.IsEmpty() || (!bSilentLine && !IsValid(Wave.Get()))) return false;
    const int32 Taken=bSilentLine ? QueuedBytes : QueuedBytes-Wave->GetAvailableAudioByteCount();
    const double Slot=ClawClip::SlotAt(FPlatformTime::Seconds(),HeardAt,Taken);
    if (Slot<0. || Slot>=double(FaceTrack.Num()) || ClawClip::Spoken(Slot,QueuedBytes)) return false;
    // Keys describe the middle of their 10 ms.
    const double Centre=FMath::Max(Slot-.5,0.);
    const int32 First=int32(Centre);
    const int32 Second=FMath::Min(First+1,FaceTrack.Num()-1);
    const float Mix=float(Centre-double(First));
    for (int32 K=0;K<FClawFace::Count;++K)
    {
        Face.Value[K]=FMath::Lerp(FaceTrack[First].Value[K],FaceTrack[Second].Value[K],Mix);
    }
    CatId=TalkingCat;
    return true;
}

void UClawLines::Silence()
{
    LeadUntil=0.;
    // The worker may still finish what it has begun, but nobody will ask for it.
    if (Job.IsValid()) Job->bCancelled.store(true);
    Job.Reset();
    if (StopAt<=0.) return;
    StopAt=0.;
    bSilentLine=false;
    CurrentSubtitle.Reset();
    HeardAt=0.;
    QueuedBytes=0;
    TalkingCat=INDEX_NONE;
    FaceTrack.Reset();
    if (IsValid(Speaker.Get()))
    {
        Speaker->Stop();
        Speaker->SetSound(nullptr);
    }
    if (IsValid(Wave.Get())) Wave->ResetAudio();
    Wave=nullptr;
    SetComponentTickEnabled(false);
}

void UClawLines::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
    const double Began=FPlatformTime::Seconds();
    Super::TickComponent(DeltaTime,TickType,ThisTickFunction);
    const bool bPrepare=Job.IsValid();
    Expire();
    if (bPrepare) TickCost+=(FPlatformTime::Seconds()-Began)*1000.;
}

void UClawLines::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
    Silence();
    Speaker=nullptr;
    Super::EndPlay(EndPlayReason);
}
