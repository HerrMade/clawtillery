#pragma once
#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "ClawEffects.generated.h"

class FJsonObject;
class UAudioComponent;
class USoundWaveProcedural;
struct FClawAir;
struct FClawEffectBank;
struct FClawEffectTake;

struct FClawEffectVoice
{
    TSharedPtr<FClawEffectTake,ESPMode::ThreadSafe> Take;
    int32 Id=INDEX_NONE;
    double Since=0.;
    float Volume=0.f;
};

UCLASS()
class CLAWTILLERYUE_API UClawEffects : public UActorComponent
{
    GENERATED_BODY()
public:
    static constexpr int32 Count=21;
    static constexpr int32 MaxVoices=5;
    UClawEffects();
    static UClawEffects* For(AActor* Actor);
    static int32 Find(const FString& Name);
    static bool SelfTest(FString& Problem);
    // Playback requests, not a claim about the physical output device.
    int32 EffectStarts=0, AirStarts=0;
    // Plays the effects of a frame and keeps the ambience of its map running.
    void Hear(const FJsonObject& Frame);
    // The player's own settings as linear gain from 0 to 1.
    void SetVolume(float Share);
    void SetAmbience(float Share);
    void SampleLaunch(float Share);
    // Cuts the effects at once, the ambience fades out.
    void Silence();
    virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
    virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;
private:
    UPROPERTY(Transient) TArray<TObjectPtr<UAudioComponent>> Speakers;
    UPROPERTY(Transient) TObjectPtr<UAudioComponent> AirSpeaker;
    UPROPERTY(Transient) TObjectPtr<USoundWaveProcedural> AirWave;
    TArray<FClawEffectVoice> Voices;
    TSharedPtr<FClawEffectBank,ESPMode::ThreadSafe> Bank;
    TSharedPtr<FClawAir,ESPMode::ThreadSafe> Air;
    double NextAt[Count]={};
	uint32 Variation[Count]={};
    double DuckUntil=0., AirRetryAt=0.;
    float SpeechNow=0.f, EffectShare=1.f, AmbienceShare=1.f;
    bool bReported=false;
    static bool Enabled();
    bool IsLoaded();
    int32 Sounding() const;
    bool IsTalking(double Now);
    bool IsAirPlaying() const;
    float GainOf(const FClawEffectVoice& Voice) const;
    void Balance();
    UAudioComponent* SpeakerAt(int32 Index);
    void Surround(const FJsonObject& Frame, double Now);
    void HaltAir();
    void Start(int32 Id, float Level, float Pan, float Far, double Now);
    void Cut(int32 Index);
    void Expire(double Now);
};
