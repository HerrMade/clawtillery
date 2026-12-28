#pragma once
#include "Containers/Array.h"
#include "Containers/UnrealString.h"

struct FClawCard
{
    FString Name;
    bool bSoftware=false;
};

// First real card of a list that starts with the fastest one. Without any, the card of the main screen.
FString PickRenderingCard(const TArray<FClawCard>& Cards, const FString& Screen);

// Name of the card Unreal will render on. Works before the renderer exists. A laptop or a remote session
// can show its picture through another adapter, which GetPrimaryGPUBrand() would return.
FString ClawRenderingCard();
