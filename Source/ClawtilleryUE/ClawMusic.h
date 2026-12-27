#pragma once
#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "ClawMusic.generated.h"

class UAudioComponent;
class USoundWaveProcedural;
struct FClawMusicMix;
struct FClawMusicLoad;

UCLASS()
class CLAWTILLERYUE_API UClawMusic : public UActorComponent
{
    GENERATED_BODY()
public:
    static constexpr int32 Count=14;
    UClawMusic();
    static UClawMusic* For(AActor* Actor);
    static int32 Find(const FString& Name);
    static bool SelfTest(FString& Problem);
    // Playback requests, not a claim about the physical output device.
    int32 MusicStarts=0;
    void Follow(int32 Track, bool bQuiet, bool bSpeaking, bool bPending=false);
    // The player's own setting as linear gain from 0 to 1. Follow applies it without a jump.
    void SetVolume(float Share);
    bool Toggle();
    void Announce(const FString& Text, FString& Slot);
    void TickNotice(FString& Slot);
    void Halt();
    virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;
private:
    UPROPERTY(Transient) TObjectPtr<UAudioComponent> Speaker;
    UPROPERTY(Transient) TObjectPtr<USoundWaveProcedural> Wave;
    TSharedPtr<FClawMusicMix,ESPMode::ThreadSafe> Mix;
    TSharedPtr<FClawMusicLoad,ESPMode::ThreadSafe> Load;
    int32 Wanted=INDEX_NONE;
    uint32 Broken=0;
    bool bOn=true;
    float UserShare=1.f;
    double DuckUntil=0., RetryAt=0., ShownUntil=0.;
    FString Shown;
    bool IsRunning() const;
    void StartLoad(int32 Id);
    void TakeLoad();
    void KeepPlaying(double Now);
};
