#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ClawStage.generated.h"

class UProceduralMeshComponent;
class UMaterialInterface;
class UTexture;
class UMaterialInstanceDynamic;
class UDirectionalLightComponent;
class UExponentialHeightFogComponent;
class USkyAtmosphereComponent;
class UPointLightComponent;
class ACameraActor;
class FJsonObject;
struct FClawComb;
struct FClawTurf;
struct FClawShelf;
struct FClawTileFiles;
struct FClawTileBatch;
struct FClawSurvey;

struct FClawLoadMeter
{
    int32 Loads = 0;
    int32 TerrainVerts = 0;
    int32 OtherVerts = 0;
    double Read = 0.;
    double Convert = 0.;
    double Submit = 0.;
    double Terrain = 0.;
    double Other = 0.;

    static constexpr int32 FromInline = 1;
    static constexpr int32 FromFile = 2;
    static constexpr int32 FromMask = 3;
    static constexpr int32 IsTerrain = 4;
    static constexpr int32 IsChanged = 8;
    double InlineOther = 0.;
    double InlineTerrain = 0.;
    double FileOther = 0.;
    double FileTerrain = 0.;
    double Mask = 0.;
    double TopTime = 0.;
    uint32 TopKey = 0;
    int32 TopBytes = 0;
    int32 TopSource = 0;
    uint32 Key = 0;
    bool bChanged = false;

    void Aim(uint32 NewKey, bool bNewChanged)
    {
        Key = NewKey;
        bChanged = bNewChanged;
    }

    void Rank(double Seconds, int32 Bytes, int32 Source)
    {
        if (Seconds <= TopTime) return;
        TopTime = Seconds;
        TopKey = Key;
        TopBytes = Bytes;
        TopSource = Source + (bChanged ? IsChanged : 0);
    }

    void Note(bool bInline, bool bGround, int32 Bytes, double ReadTime, int32 MaskBytes, double MaskTime)
    {
        const int32 Group = bGround ? IsTerrain : 0;
        double& Sum = bInline ? (bGround ? InlineTerrain : InlineOther) : (bGround ? FileTerrain : FileOther);
        Sum += ReadTime;
        Mask += MaskTime;
        Rank(ReadTime, Bytes, (bInline ? FromInline : FromFile) + Group);
        Rank(MaskTime, MaskBytes, FromMask + Group);
    }

    void Add(bool bGround, int32 Verts, double Start, double ReadEnd, double MaskTime, double SubmitStart, double End)
    {
        ++Loads;
        Read += ReadEnd - Start + MaskTime;
        Convert += SubmitStart - ReadEnd - MaskTime;
        Submit += End - SubmitStart;
        if (bGround)
        {
            TerrainVerts += Verts;
            Terrain += End - Start;
        }
        else
        {
            OtherVerts += Verts;
            Other += End - Start;
        }
    }
};

// One welded corner of the hull behind a team outline, in the space of its part.
struct FClawHem
{
    FVector3f Home = FVector3f::ZeroVector;
    FVector3f Away = FVector3f::UpVector;
    // How far the combed coat stands off here, and the farthest this corner moves without a fold.
    float Fur = 0.f;
    float Room = 0.f;
};

// Team mark on the ground below one standing cat, in Unreal units. Ground holds the height below
// the middle and at eight points around it, see Footing() in ClawGroom.cpp for the wire format.
struct FClawFoot
{
    FVector Spot = FVector::ZeroVector;
    double Ground[9] = {};
    double Turn = 0.;
    double Band = 0.;
    int32 Id = INDEX_NONE;
    int32 Team = INDEX_NONE;

    // True while nobody could see the difference, so a resting picture uploads nothing.
    bool Matches(const FClawFoot& Other) const
    {
        if (Id != Other.Id || Team != Other.Team || !Spot.Equals(Other.Spot, .1)
            || FMath::Abs(FMath::FindDeltaAngleRadians(Turn, Other.Turn)) > .01
            || FMath::Abs(Band - Other.Band) > .06 * Other.Band) return false;
        for (int32 K = 0; K < 9; ++K) if (FMath::Abs(Ground[K] - Other.Ground[K]) > .1) return false;
        return true;
    }
};

struct FClawSlot
{
    UProceduralMeshComponent* Model = nullptr;
    UMaterialInstanceDynamic* Paint = nullptr;
    UMaterialInterface* Look = nullptr;
    uint32 Key = 0;
    uint32 Flags = 0;
    FLinearColor Tint = FLinearColor::Transparent;
    float Glow = -1;
    // Waterline last written to Paint. Only terrain uses it.
    float Tide = -1.e30f;
    // Rain and snow last written to Paint, 0 to 1. Only terrain uses them.
    float Rain = 0.f;
    float Snow = 0.f;
    bool bCoat = false;
    // Last expression written to Paint: region, four lip and four brow values.
    float Face[9] = {};
    // Soot (above zero) or water (below) last written to the coat and its fibres.
    float Wear = 0.f;
    // Fibres grown on Model by ClawGroom.cpp. Tier 0 is bare, 1 distant, 2 follow, 3 portrait.
    UProceduralMeshComponent* Fuzz = nullptr;
    uint32 FuzzKey = 0;
    int32 Tier = 0;
    // Frames for which this coat was hidden or thicker than needed.
    int32 Idle = 0;
    // Team marking by ClawGroom.cpp. Crew is the id of the cat that owns this part, Duty its role.
    int32 Crew = INDEX_NONE;
    uint8 Duty = 0;
    // Hull behind the outline. A key of zero means outdated. EdgeWide is the width that its vertices
    // carry, the transform adds the rest, and bEdgeFur tells whether they also clear the fibres.
    UProceduralMeshComponent* Edge = nullptr;
    uint32 EdgeKey = 0;
    float EdgeWide = -1.f;
    bool bEdgeFur = false;
    TArray<FClawHem> Hem;
    FBox HemBox = FBox(ForceInit);
    // Cloth badges with the team symbol, on torsos only.
    UProceduralMeshComponent* Patch = nullptr;
    uint32 PatchKey = 0;
    int32 PatchTeam = INDEX_NONE;
    bool bIntact = false;
    bool bTissue = false;
    // Presentation glide: pose on screen when the last scene arrived, and its authoritative end pose.
    FTransform From = FTransform::Identity;
    FTransform Goal = FTransform::Identity;
    bool bPlaced = false;
    bool bGlide = false;
};

// Presentation clock shared by the camera and all moving parts. It runs through simulated
// time at real speed and trails the newest scene by about one tick at most, so rendered
// frames without a new scene still advance. It never runs past the newest scene.
struct FClawPace
{
    static constexpr double Tick = 1. / 60.;
    FVector EyeFrom = FVector::ZeroVector;
    FVector EyeTo = FVector::ZeroVector;
    FVector SkyFrom = FVector::ZeroVector;
    FVector SkyTo = FVector::ZeroVector;
    FVector FillFrom = FVector::ZeroVector;
    FVector FillTo = FVector::ZeroVector;
    FQuat LookFrom = FQuat::Identity;
    FQuat LookTo = FQuat::Identity;
    float LensFrom = 60.f;
    float LensTo = 60.f;
    float Aspect = 0.f;
    double Reach = 0.;
    double Span = 0.;
    double Done = 0.;
    // Simulation steps requested for the scene that has not arrived yet.
    int32 Due = 0;
    int32 Mode = 0;
    bool bCut = true;

    double Rest() const { return FMath::Max(0., Span - Done); }
    // Whether the lens went further than any ride takes it in this time. Distance is the way to what it looks at.
    bool IsLeap(const FVector& From, const FVector& To, double Distance) const
    {
        const double Stride = FMath::Clamp(.35 * FMath::Min(Distance, Reach), 30., 160.);
        return FVector::Dist(From, To) > Stride * FMath::Clamp(Span / Tick, 1., 3.);
    }
    double Share() const { return Span > Done ? Done / Span : 1.; }
    void Extend()
    {
        Span = Rest() + Due * Tick;
        Done = 0.;
        Due = 0;
    }
    void Advance(double Seconds)
    {
        const double Passed = FMath::Max(0., Seconds);
        // Delay above one tick only follows a hitch. It fades quickly and never exceeds two ticks.
        const double Excess = FMath::Max(0., Rest() - Passed - Tick);
        Done = FMath::Clamp(Done + Passed + Excess * FMath::Min(1., 6. * Passed), Span - 2. * Tick, Span);
        if (Span - Done < 1.e-6) { Done = Span; }
    }
};

// The cat that the fill and rim light belong to. Slip is what is left of a handover
// between two subjects, so the light wanders across instead of jumping.
struct FClawHero
{
    FVector Spot = FVector::ZeroVector;
    FVector Slip = FVector::ZeroVector;
    FVector Eye = FVector::ZeroVector;
    int32 Id = INDEX_NONE;
    bool bSet = false;
};

// Plan of the warm-up between Setup() and the first scene: one new material per rendered frame.
// Each look rests in its first frame and moves in all later ones, because a moving part also
// goes through the velocity pass. So one more frame follows after the last look.
struct FClawWarmup
{
    int32 Looks = 0;
    int32 Step = INDEX_NONE;

    void Open(int32 Count)
    {
        Looks = FMath::Max(0, Count);
        Step = Looks > 0 ? 0 : INDEX_NONE;
    }
    void Close() { Step = INDEX_NONE; }
    bool IsOpen() const { return Step != INDEX_NONE; }
    bool HasNext() const { return IsOpen() && Step <= Looks; }
    // Uses up one frame. Returns the look to add in it, or INDEX_NONE if the others only move.
    int32 Take()
    {
        const int32 Look = Step < Looks ? Step : INDEX_NONE;
        ++Step;
        return Look;
    }
};

UCLASS()
class CLAWTILLERYUE_API AClawStage : public AActor
{
    GENERATED_BODY()
public:
    AClawStage();
    bool Setup();
    bool Show(const TSharedPtr<FJsonObject>& Frame, const FString& Cache, float Aspect);
    void ResetStage();
    void ReleaseTerrainFiles();
    void PrepareTiles(const FJsonObject& Frame,const FString& Cache);
    bool TilesReady(bool bFirst);
    int32 TileJobs=0,TileDeferrals=0;
    double MaxTileWaitMs=0.,MaxTileLatencyMs=0.;
    static bool TerrainFileSelfTest(FString& Problem);
    // Announces how many simulation steps the next scene will contain.
    void Expect(int32 Steps);
    // Moves camera and parts towards the newest scene. Call once per rendered frame, after Show.
    void Glide(float DeltaSeconds);
    // The last scene moved the lens somewhere else instead of taking it along.
    bool HasLeapt() const { return bLeap; }
    // Jumps to the newest scene at once, for exact captures.
    void Settle();
    // The next scene is shown as a hard cut.
    void ForgetGlide();
    int32 WarmedMaterials() const { return Warmup.IsOpen()?WarmModels.Num():WarmedCount; }
    // Only runs during the warm-up before the first scene, then switches itself off.
    virtual void Tick(float DeltaSeconds) override;
    UPROPERTY() TObjectPtr<ACameraActor> Camera;
    bool bMeterLoads = false;
    FClawLoadMeter LoadMeter;
private:
    UProceduralMeshComponent* MakeMesh();
    // Draws every material of this quality once without covering a pixel, see ClawWarm in the cpp.
    void OpenWarmup();
    void CloseWarmup();
    FClawWarmup Warmup;
    UPROPERTY() TArray<TObjectPtr<UMaterialInterface>> WarmLooks;
    UPROPERTY() TArray<TObjectPtr<UProceduralMeshComponent>> WarmModels;
    // Stand-in for the character and venue lights, on the lens and only during the warm-up.
    UPROPERTY() TObjectPtr<UPointLightComponent> WarmLamp;
    UPointLightComponent* MakeWarmLamp();
    double WarmSince = 0.;
    int32 WarmedCount = 0;
    bool bSceneReady = false;
    bool bWarmLow = false;
    UPROPERTY() TObjectPtr<UDirectionalLightComponent> Sun;
    UPROPERTY() TObjectPtr<UExponentialHeightFogComponent> Haze;
    UPROPERTY() TObjectPtr<USkyAtmosphereComponent> Air;
    UPROPERTY() TObjectPtr<class USkyLightComponent> SkyFill;
    UPROPERTY() TObjectPtr<UPointLightComponent> HeroFill;
    UPROPERTY() TObjectPtr<UPointLightComponent> HeroRim;
    FClawHero HeroLead;
    FVector LeadHero(const FJsonObject& Frame, const FVector& Eye, const FVector& Aim, float Width, double Focus, double Seconds);
    // Low quality only: the single shadow cascade currently spans a whole map view.
    bool bWideShadow = false;
    // Distance to the shoreline of the playable terrain, sampled by M_Tide.
    UPROPERTY() TObjectPtr<class UTexture2D> Coast;
    TArray<FVector2D> Shoreline;
    FLinearColor CoastChart = FLinearColor::Black;
    double CoastLevel = 0.0;
    uint32 CoastMark = 0;
    // Sea level and tile positions of the last sweep. Reloaded terrain sets the flag.
    uint32 CoastLayout = 0;
    bool bCoastStale = true;
    int32 CoastStep = INDEX_NONE;
    // Distance map that is being worked out over several frames.
    TSharedPtr<FClawSurvey> CoastSurvey;
    void TraceCoast(const TArray<UProceduralMeshComponent*>& Tiles, double SeaLevel);
    void TendSea(const FVector& KeyAxis, const FLinearColor& Beam);
    void WetGround(const FJsonObject& Frame);
    void ForgetCoast();
    UPROPERTY() TObjectPtr<UPointLightComponent> Flash;
    UPROPERTY() TObjectPtr<UMaterialInterface> Surface;
    UPROPERTY() TObjectPtr<UMaterialInterface> Ocean;
    // Same look with fewer waves and noise layers, used at low quality.
    UPROPERTY() TObjectPtr<UMaterialInterface> OceanLite;
    UPROPERTY() TObjectPtr<UMaterialInterface> Solid;
    UPROPERTY() TObjectPtr<UMaterialInterface> Ground;
    UPROPERTY() TObjectPtr<UMaterialInterface> GroundLite;
    UPROPERTY() TObjectPtr<UMaterialInterface> Atelier;
    UPROPERTY() TObjectPtr<UMaterialInterface> Weathered;
    UPROPERTY() TObjectPtr<UMaterialInterface> Embers;
    UPROPERTY() TObjectPtr<UMaterialInterface> Fur;
    UPROPERTY() TObjectPtr<UMaterialInterface> CrewRim;
    UPROPERTY() TObjectPtr<UMaterialInterface> Strand;
    UPROPERTY() TObjectPtr<UMaterialInterface> Iris;
    void GroomCats(const FVector& Eye, double Lens, double Density, bool bPortrait);
    TSharedPtr<FClawComb> Brush;
    static void Shave(FClawSlot& Slot);
    // Team badges and the coloured edge, on every quality. Uses no light and no depth trick.
    void MarkCrews(const FJsonObject& Frame, const FVector& Eye, double Lens, bool bPortrait);
    static void Unmark(FClawSlot& Slot);
    // One entry per team, plus the neutral cloth that all teams share.
    UPROPERTY() TArray<TObjectPtr<UMaterialInstanceDynamic>> CrewPaint;
    UPROPERTY() TArray<TObjectPtr<UMaterialInstanceDynamic>> CrewEdge;
    UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> CrewCloth;
    TArray<FLinearColor> CrewHue;
    // Marks on the ground below all standing cats in one mesh: section 0 is ink, 1+K is team K.
    // Without ground data in the frame there is no mark. An empty list hides the mesh.
    void TreadCrews(TArray<FClawFoot> Feet);
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> CrewFloor;
    TArray<FClawFoot> CrewFeet;
    // Receipt on the back of the debtor while this camera has a clear line to that cat, on every
    // quality. One bill per match means one mesh. A skin key of zero means outdated.
    void PinBill(const FJsonObject& Frame);
    void DropBill();
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> BillSlip;
    uint32 BillSkin = 0;
    int32 BillAmount = 0;
    void TendTurf(bool bWanted, const TSet<uint32>& Fresh);
    void ClearTurf();
    TSharedPtr<FClawTurf> Turf;
    UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> TurfPaint;
    UPROPERTY() TObjectPtr<UTexture> Timber;
    UPROPERTY() TObjectPtr<UTexture> Stone;
    UPROPERTY() TObjectPtr<UTexture> Grain;
    UPROPERTY() TObjectPtr<UTexture> MapInlay;
    UPROPERTY() TArray<TObjectPtr<UPointLightComponent>> DistrictLamps;
    FString DistrictName;
    int32 DistrictGrade=INDEX_NONE;
    void LightDistrict(bool bLow);
    void DressMap(UMaterialInstanceDynamic* Paint) const;
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> Sparks;
    TMap<uint32, FClawSlot> Parts;
    FClawPace Pace;
    bool bLeap = false;
    // Ids of the parts that are under way. Resting parts and terrain are never touched.
    TArray<uint32> Movers;
    void PlanGlide(const FJsonObject& Frame, const FJsonObject& Cam, const FVector& Eye, const FQuat& Look, float Lens, double Reach, float Aspect);
    void Steer(uint32 Id, FClawSlot& Slot, const FTransform& Goal);
    void PlaceGlide();
    TSharedPtr<FClawShelf> Shelf;
    TSharedPtr<FClawTileFiles> TerrainFiles;
    TSharedPtr<FClawTileBatch> TileBatch;
    float FlashLevel = 0;
    int32 SparkSpare = 0;
    // Explosions, shock fronts and projectile ribbons, see ClawPyro.cpp.
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> Plumes;
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> Streaks;
    // Rain and snow have their own layer, so they never take room from a blast.
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> Drops;
    UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> Fumes;
    void SetupPyro();
    void ClearPyro();
    bool DrawPyro(const FJsonObject& Frame);
    FLinearColor Mist = FLinearColor(-1.f,-1.f,-1.f,-1.f);
    bool LoadGeometry(UProceduralMeshComponent* Model, const FString& Path, const FString& Encoded, bool bTerrain, bool bTissue = false);
    void PoseFaces(const FJsonObject& Frame);
    void StainCoats(const FJsonObject& Frame);
    bool DrawSparks(const FString& Data);
    void Dress(UMaterialInstanceDynamic* Paint) const;
    FString Venue;
    // day, sunset or night where the mission sets it. Empty leaves the choice to the map.
    FString Hour;
    // Camera-centred panorama dome. Moods and mapping live in ClawSky in the cpp.
    void BuildSky();
    void DressSky();
    void PaintSky(const FLinearColor& Fog, const FLinearColor& Beam, const FVector& Eye, bool bLow);
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> SkyDome;
    UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> SkyPaint;
    FString SkySite;
    // -1 not dressed yet, 0 full material, 1 low quality material.
    int32 SkyGrade = -1;
    void TendHinterland(int32 Detail);
    void ClearHinterland();
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> Hinterland;
    FString HinterlandSite;
    FVector2D HinterlandHub = FVector2D::ZeroVector;
    int32 HinterlandGrade = INDEX_NONE;
};
