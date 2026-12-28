#include "ClawAdapter.h"
#include "HAL/PlatformMisc.h"
#include "Templates/RefCounting.h"
#include "Windows/AllowWindowsPlatformTypes.h"
#include <dxgi1_6.h>
#include "Windows/HideWindowsPlatformTypes.h"

FString PickRenderingCard(const TArray<FClawCard>& Cards,const FString& Screen)
{
    for (const FClawCard& Card:Cards) if (!Card.bSoftware && !Card.Name.IsEmpty()) return Card.Name;
    return Screen;
}

FString ClawRenderingCard()
{
    // Same order as in D3D12RHI and D3D11RHI, which also ask for high performance first.
    TArray<FClawCard> Cards;
    TRefCountPtr<IDXGIFactory6> Factory;
    if (SUCCEEDED(CreateDXGIFactory1(IID_PPV_ARGS(Factory.GetInitReference()))))
    {
        for (UINT Index=0;Index<16;++Index)
        {
            TRefCountPtr<IDXGIAdapter1> Adapter;
            if (FAILED(Factory->EnumAdapterByGpuPreference(Index,DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE,IID_PPV_ARGS(Adapter.GetInitReference())))) break;
            DXGI_ADAPTER_DESC1 About{};
            if (SUCCEEDED(Adapter->GetDesc1(&About))) Cards.Add({FString(About.Description),(About.Flags & DXGI_ADAPTER_FLAG_SOFTWARE)!=0});
        }
    }
    return PickRenderingCard(Cards,FPlatformMisc::GetPrimaryGPUBrand());
}
