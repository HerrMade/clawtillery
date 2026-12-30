#pragma once
#include "CoreMinimal.h"

// Local presentation only. The game has one controller per process. Read and
// update on the game thread, independently of the cast, match and wire format.
namespace ClawUi
{
    inline bool bEnglish=false;
    inline bool English() { return bEnglish; }
    inline void SetEnglish(bool bEnabled) { bEnglish=bEnabled; }
}

// Keep each format a literal: Unreal checks both branches at compile time.
#define CT_UI(De, En) (ClawUi::English() ? TEXT(En) : TEXT(De))
#define CT_FMT(De, En, ...) (ClawUi::English() ? FString::Printf(TEXT(En), __VA_ARGS__) : FString::Printf(TEXT(De), __VA_ARGS__))
