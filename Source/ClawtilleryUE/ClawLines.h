#pragma once
#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "Sound/SoundWaveProcedural.h"
#include <atomic>
#include "ClawLines.generated.h"

class UAudioComponent;
struct FClawLineJob;

// The queue of one line. It notes when the mixer takes the first recorded sample.
UCLASS()
class UClawLineWave : public USoundWaveProcedural
{
    GENERATED_BODY()
public:
    virtual int32 GeneratePCMData(uint8* PCMData, const int32 SamplesNeeded) override;
    // Platform time of that block, 0 before. Written by the mixer, read by the game thread.
    std::atomic<double> TakenAt{0.};
};

// Facial controls measured from a recording, each from 0 to 1. Keys are the names the cat rig uses.
struct FClawFace
{
    enum EControl { Open, Wide, Round, Press, Loud, Accent, Count };
    static const TCHAR* const Keys[Count];
    static constexpr int32 KeysPerSecond=100;
    float Value[Count]={};
};

// What one line costs on one thread, in ms. Decode and Face are parts of Total.
struct FClawSayCost
{
    double Decode=0., Face=0., Total=0.;
};

UCLASS()
class CLAWTILLERYUE_API UClawLines : public UActorComponent
{
    GENERATED_BODY()
public:
    UClawLines();
    static UClawLines* For(AActor* Actor);
    // The proper name of a voice bank, or an empty string if there is no such bank.
    static FString KnownBank(const FString& Name);
    // The bank for the next match. Muting and -NoSound win, then -ClawVoice, then Preferred.
    static FString Choice(bool bMuted, const FString& Preferred=TEXT("defamily"));
    // Accepts the line at once. A worker prepares it, and a later tick starts the sound.
    void Say(const FString& Clip, int32 CatId=INDEX_NONE, float Tipsy=0.f, int32 Tone=0, const FString& Score=FString(), const FString& Caption=FString());
    // The last Say() on the game thread. Decode and Face stay 0 there, a worker does both.
    FClawSayCost Cost;
    // The worker's share of the last finished line. It never held the game thread.
    FClawSayCost WorkerCost;
    // Game thread time of the ticks since a reader last cleared it, in ms. A prepared line starts there.
    double TickCost=0., WorkerPeakMs=0.;
    // Lines that the mixer really took: number, platform time of the first, longest wait since Say() in seconds.
    int32 HeardLines=0;
    double FirstHeardAt=0., LongestWait=0.;
    // Anticipation belongs only to the mix. It never advances subtitles or face keys.
    void PrepareLine(bool bPending) { LeadUntil=bPending?FPlatformTime::Seconds()+.24:0.; }
    // An audible line that is still being prepared keeps the mix lowered.
    bool IsImminent() const { return FPlatformTime::Seconds()<LeadUntil || (Volume>0.f && Job.IsValid()); }
    double LeadUntil=0.;
    float Volume=1.f;
    void SetVolume(float Share);
    FString CurrentSubtitle;
    int32 CurrentSpeaker() const { return TalkingCat; }
    void Preview(const FString& Bank, int32 Voice, bool bTipsy=false);
    // The decoder and measurement used by Say, without any playback. False if either yields nothing.
    static bool Analyse(const FString& Clip, TArray<FClawFace>& Track);
    static bool SelfTest(FString& Problem,AActor* ProbeOwner=nullptr);
    // The speaking cat and its face at the audible position. False while nothing is heard.
    bool Articulate(int32& CatId, FClawFace& Face);
    // True from the first block the mixer takes until the voice has faded, for matches and previews.
    bool IsSpeaking() const;
    // May also be a caption timed from the trimmed PCM when speech volume is zero.
    bool HasDialogue() const;
    void Silence();
    virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
    virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;
private:
    UPROPERTY(Transient) TObjectPtr<UAudioComponent> Speaker;
    UPROPERTY(Transient) TObjectPtr<UClawLineWave> Wave;
    bool bSilentLine=false;
    double StopAt=0.;
    // The accepted line until its sound is ready. A result that is no longer held here is never used.
    TSharedPtr<FClawLineJob,ESPMode::ThreadSafe> Job;
    // The only task of this component in the thread pool. A newer line waits until it has ended.
    TWeakPtr<FClawLineJob,ESPMode::ThreadSafe> Running;
    void Order(const TSharedRef<FClawLineJob,ESPMode::ThreadSafe>& Next, int32 CatId, const FString& Caption);
    void Dispatch();
    void HandOver();
    void Listen();
    void Expire();
    TArray<FClawFace> FaceTrack;
    int32 TalkingCat=INDEX_NONE, QueuedBytes=0;
    double HeardAt=0.;
    TMap<FString,TArray<FString>> PreviewBanks;
    TMap<FString,int32> PreviewTurns;
};
