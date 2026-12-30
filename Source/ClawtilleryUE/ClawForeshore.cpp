#include "ClawStage.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include "Misc/AutomationTest.h"
#include "Misc/Crc.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "ProceduralMeshComponent.h"

struct FClawTurf
{
    struct FPatch
    {
        UProceduralMeshComponent* Mesh=nullptr;
        FTransform Place;
        TSet<uint32> Roots;
        // Sea level this growth was planted for.
        double Tide=-1.e6;
        uint32 Key=0,Print=0;
        int32 Faces=0;
        bool bStale=true;
    };
    TMap<uint32,FPatch> Patches;
    FString Site;
    double Tide=-1.e6;
    // Part id of the water, so a resting sea costs one lookup per frame.
    uint32 Sea=0;
    bool bBand=true;
    int32 Faces=0;
};

namespace ClawShore
{
    constexpr int32 TileLimit=32000;
    constexpr int32 SiteLimit=320000;
    constexpr double BedHeight=34.0;
    constexpr double FullTurn=6.283185307179586;
    constexpr double DampFloor=2.7;
    constexpr double DampRoof=19.0;

    static TAutoConsoleVariable<int32> TideBand(
        TEXT("Claw.Shore.TideBand"),1,
        TEXT("0: Uferfelsen wie bisher, 1: nasses Gezeitenband an Felsen und Simsen."),
        ECVF_Default);

    struct FStyle
    {
        const TCHAR* Site;
        FLinearColor Strata[3];
        FLinearColor Crest,Leaf,Tip,Straw;
        float Lawn,Scrub,Rubble,Ledge,Dust,Chalk=1.f;
        // Mussel banks on steep faces at the waterline.
        float Crust=1.f;
        // Paint with more red per green than this is planks or gift wrap. Nothing grows or gathers there.
        float Plank=1.e6f;
    };

    static const FStyle* FindStyle(const FString& Site)
    {
        static const FStyle Styles[]=
        {
            {TEXT("harbor"),{FLinearColor(.92f,.76f,.52f),FLinearColor(.83f,.58f,.34f),FLinearColor(.74f,.48f,.36f)},
                FLinearColor(.97f,.86f,.64f),FLinearColor(.44f,.62f,.28f),FLinearColor(.8f,.84f,.44f),FLinearColor(.76f,.72f,.4f),.95f,.16f,.8f,1.f,.45f},
            {TEXT("pirate"),{FLinearColor(.88f,.76f,.57f),FLinearColor(.7f,.52f,.38f),FLinearColor(.78f,.65f,.5f)},
                FLinearColor(.95f,.87f,.7f),FLinearColor(.36f,.6f,.27f),FLinearColor(.7f,.83f,.36f),FLinearColor(.74f,.7f,.38f),.9f,.15f,.9f,1.f,.45f,.4f,1.f,1.3f},
            {TEXT("backyard"),{FLinearColor(.74f,.62f,.45f),FLinearColor(.6f,.48f,.36f),FLinearColor(.66f,.6f,.52f)},
                FLinearColor(.84f,.78f,.62f),FLinearColor(.38f,.64f,.22f),FLinearColor(.72f,.87f,.34f),FLinearColor(.78f,.74f,.4f),1.f,.08f,.22f,.6f,.4f},
            {TEXT("winter"),{FLinearColor(.6f,.67f,.77f),FLinearColor(.7f,.76f,.85f),FLinearColor(.5f,.56f,.67f)},
                FLinearColor(.95f,.97f,1.f),FLinearColor(.56f,.64f,.6f),FLinearColor(.9f,.95f,1.f),FLinearColor(.74f,.68f,.54f),.5f,.12f,.7f,.85f,.88f,1.f,1.f,1.15f},
            // Coral sand with sea grass, thinner than a lawn so that cats and crates stay readable.
            {TEXT("aquarium"),{FLinearColor(.88f,.64f,.54f),FLinearColor(.74f,.5f,.5f),FLinearColor(.9f,.76f,.6f)},
                FLinearColor(.97f,.89f,.76f),FLinearColor(.2f,.54f,.46f),FLinearColor(.6f,.85f,.58f),FLinearColor(.8f,.58f,.5f),.42f,.07f,.42f,.6f,.4f,.45f,.7f},
            {TEXT("hirnsdorf"),{FLinearColor(.63f,.43f,.28f),FLinearColor(.46f,.28f,.21f),FLinearColor(.76f,.51f,.31f)},
                FLinearColor(.9f,.69f,.4f),FLinearColor(.43f,.57f,.17f),FLinearColor(.82f,.78f,.25f),FLinearColor(.89f,.62f,.28f),1.f,.12f,.24f,0.f,.39f,1.f,0.f,1.3f},
            {TEXT("graz"),{FLinearColor(.68f,.48f,.35f),FLinearColor(.65f,.34f,.22f),FLinearColor(.54f,.56f,.5f)},
                FLinearColor(.82f,.77f,.64f),FLinearColor(.26f,.47f,.28f),FLinearColor(.51f,.71f,.38f),FLinearColor(.83f,.68f,.51f),.27f,.04f,.055f,0.f,.41f,.44f,0.f},
            {TEXT("schloss"),{FLinearColor(.6f,.54f,.52f),FLinearColor(.5f,.45f,.41f),FLinearColor(.74f,.64f,.51f)},
                FLinearColor(.84f,.79f,.69f),FLinearColor(.36f,.5f,.26f),FLinearColor(.64f,.72f,.38f),FLinearColor(.7f,.64f,.42f),.5f,.08f,.115f,0.f,.3f,.6f,0.f},
            // Masonry: no rock ledges, only weeds and a few chips in worn corners.
            {TEXT("abbey"),{FLinearColor(.72f,.66f,.57f),FLinearColor(.6f,.55f,.49f),FLinearColor(.66f,.58f,.48f)},
                FLinearColor(.84f,.79f,.69f),FLinearColor(.36f,.5f,.26f),FLinearColor(.64f,.72f,.38f),FLinearColor(.7f,.64f,.42f),.4f,.06f,.12f,0.f,.4f,.5f},
        };
        for (const FStyle& Row:Styles) if (Site.Contains(Row.Site)) return &Row;
        return nullptr;
    }

    static uint32 Stir(uint32 H)
    {
        H^=H>>16; H*=0x7feb352du;
        H^=H>>15; H*=0x846ca68bu;
        return H^(H>>16);
    }
    static uint32 Lot(int32 I,int32 J,uint32 Salt)
    {
        return Stir(static_cast<uint32>(I)*73856093u+Stir(static_cast<uint32>(J)*19349663u+Salt));
    }
    static float Unit(uint32 Dice,int32 Step)
    {
        return static_cast<float>(Stir(Dice+static_cast<uint32>(Step)*0x9e3779b9u)>>8)/16777216.f;
    }
    static float Drift(const FVector& Spot,double Scale,double Shift)
    {
        return FMath::PerlinNoise3D(Spot*Scale+FVector(Shift,.37*Shift,-Shift));
    }
    static FLinearColor Blend(const FLinearColor& A,const FLinearColor& B,float Share)
    {
        return A+(B-A)*Share;
    }
    static float Luma(const FLinearColor& Dye)
    {
        return .3f*Dye.R+.59f*Dye.G+.11f*Dye.B;
    }
    static float Verdure(const FLinearColor& Dye)
    {
        return Dye.G>.92f*Dye.R ? FMath::Clamp((Dye.G-.5f*(Dye.R+Dye.B)-.05f)*8.f,0.f,1.f) : 0.f;
    }

    static float Damp(const FVector& Spot,double Tide)
    {
        const double Above=Spot.Z-Tide;
        if (Above<=DampFloor) return 1.f;
        if (Above>=DampRoof) return 0.f;
        const float Line=14.f+5.f*Drift(FVector(Spot.X,Spot.Y,0.0),.023,11.7);
        return 1.f-FMath::SmoothStep(.3f*Line,Line,static_cast<float>(Above));
    }
    static FLinearColor Soak(const FLinearColor& Dye,const FLinearColor& Weed,float Wet)
    {
        const float Grey=Luma(Dye);
        const FLinearColor Rich=Blend(FLinearColor(Grey,Grey,Grey),Dye,1.25f)*.6f;
        return Blend(Dye,Blend(Rich,Weed,.28f*FMath::SmoothStep(.8f,1.f,Wet)),Wet);
    }

    struct FCorner
    {
        FVector Spot=FVector::ZeroVector;
        FVector Normal=FVector::UpVector;
        FLinearColor Dye=FLinearColor::White;
        double Layer=0.0;
    };

    static FCorner Between(const FCorner& A,const FCorner& B,double Share)
    {
        FCorner Result;
        Result.Spot=A.Spot+(B.Spot-A.Spot)*Share;
        Result.Normal=(A.Normal+(B.Normal-A.Normal)*Share).GetSafeNormal();
        Result.Dye=Blend(A.Dye,B.Dye,static_cast<float>(Share));
        return Result;
    }

    struct FSheet
    {
        TArray<FVector> P,N;
        TArray<FVector2D> Flat,Rise,Spare;
        TArray<FColor> C;
        TArray<FProcMeshTangent> T;
        TArray<int32> I;
        FLinearColor Weed=FLinearColor::Black;
        double Tide=0.0;
        bool bSoak=false;

        int32 Tris() const { return I.Num()/3; }
        void Reset()
        {
            P.Reset(); N.Reset(); Flat.Reset(); Rise.Reset();
            C.Reset(); T.Reset(); I.Reset();
        }

        int32 Point(const FVector& Spot,const FVector& Normal,const FLinearColor& Dye)
        {
            const FVector Side=FMath::Abs(Normal.Z)<.9 ? FVector(-Normal.Y,Normal.X,0.0) : FVector(Normal.Z,0.0,-Normal.X);
            FColor Coded=Dye.ToFColor(false);
            Coded.A=255;
            N.Add(Normal);
            T.Emplace(Side.GetSafeNormal(),false);
            Flat.Emplace(Spot.X/200.0,Spot.Y/200.0);
            Rise.Emplace(Spot.Z/200.0,0.0);
            C.Add(Coded);
            return P.Add(Spot);
        }
        void Tri(int32 A,int32 B,int32 D,const FVector& Out)
        {
            const bool bTurn=FVector::DotProduct(FVector::CrossProduct(P[D]-P[A],P[B]-P[A]),Out)<0.0;
            I.Add(A);
            I.Add(bTurn ? D : B);
            I.Add(bTurn ? B : D);
        }
        void Facet(const FVector* Spots,int32 Count,const FVector& Out,const FLinearColor& Dye)
        {
            FVector Normal=FVector::CrossProduct(Spots[2]-Spots[0],Spots[Count-1]-Spots[1]).GetSafeNormal();
            if (Normal.IsZero()) return;
            if (FVector::DotProduct(Normal,Out)<0.0) Normal=-Normal;
            const int32 Start=P.Num();
            for (int32 V=0;V<Count;++V)
                Point(Spots[V],Normal,bSoak ? Soak(Dye,Weed,Damp(Spots[V],Tide)) : Dye);
            for (int32 V=2;V<Count;++V) Tri(Start,Start+V-1,Start+V,Normal);
        }
    };

    static void Blade(FSheet& Sheet,const FVector& Root,const FVector& Lean,double Tall,double Wide,const FLinearColor& Low,const FLinearColor& High,int32 Joints=2)
    {
        const FVector Ahead=Lean.GetSafeNormal(UE_SMALL_NUMBER,FVector::ForwardVector);
        const FVector Side(-Ahead.Y,Ahead.X,0.0);
        const FVector Spoke[3]={Side,-Side,Ahead*-.7};
        const int32 Rings=FMath::Clamp(Joints,2,3);
        int32 Ring[3][3]={};
        for (int32 K=0;K<Rings;++K)
        {
            const double Along=static_cast<double>(K)/Rings;
            const double Girth=Wide*(.85+.8*Along-1.2*Along*Along);
            const FLinearColor Shade=Blend(Low,High,static_cast<float>(1.1*Along));
            const FVector Centre=Root+Lean*(Along*Along)+FVector(0.0,0.0,Tall*Along*(1.5-.5*Along));
            for (int32 E=0;E<3;++E)
                Ring[K][E]=Sheet.Point(Centre+Spoke[E]*Girth,(Spoke[E]*.6+FVector::UpVector).GetSafeNormal(),Shade);
        }
        const int32 Peak=Sheet.Point(Root+Lean+FVector(0.0,0.0,Tall),(FVector::UpVector+Ahead*.3).GetSafeNormal(),High);
        for (int32 E=0;E<3;++E)
        {
            const int32 F=(E+1)%3;
            const FVector Out=(Spoke[E]+Spoke[F])*.5+Ahead*.233;
            for (int32 K=1;K<Rings;++K)
            {
                Sheet.Tri(Ring[K-1][E],Ring[K-1][F],Ring[K][F],Out);
                Sheet.Tri(Ring[K-1][E],Ring[K][F],Ring[K][E],Out);
            }
            Sheet.Tri(Ring[Rings-1][E],Ring[Rings-1][F],Peak,Out);
        }
    }

    static FLinearColor Frost(const FLinearColor& Hue,const FStyle& Style)
    {
        return Blend(Hue,Style.Crest,.8f*Style.Dust*Style.Dust);
    }

    // Sea thrift: closed pom heads on thin stalks, rooted at one admitted point.
    static void Thrift(FSheet& Sheet,const FCorner& Here,const FVector& Wind,uint32 Dice,double Grown,const FLinearColor& Stalk,const FStyle& Style)
    {
        static const FLinearColor Hues[4]={FLinearColor(.94f,.5f,.62f),FLinearColor(.74f,.58f,.87f),FLinearColor(.97f,.92f,.82f),FLinearColor(.97f,.78f,.34f)};
        const FLinearColor Petal=Frost(Hues[(Dice>>9)%4u],Style);
        const FVector Root=Here.Spot-FVector(0.0,0.0,1.1);
        const int32 Heads=1+static_cast<int32>(2.99f*Unit(Dice,150));
        for (int32 H=0;H<Heads;++H)
        {
            const double Turn=FullTurn*(H+.6*Unit(Dice,151+H))/Heads;
            const FVector Lean=FVector(FMath::Cos(Turn),FMath::Sin(Turn),0.0)*(2.2+1.6*Unit(Dice,155+H))+Wind*1.4;
            const double Tall=Grown*(.85+.2*Unit(Dice,160+H));
            const double Wide=1.5+.7*Unit(Dice,165+H);
            const FVector Heart=Root+Lean+FVector(0.0,0.0,Tall);
            Blade(Sheet,Root,Lean,Tall,.4,Stalk,Blend(Stalk,Petal,.25f));
            FVector Rim[5];
            for (int32 K=0;K<5;++K)
            {
                const double Angle=Turn+FullTurn*K/5.0;
                Rim[K]=Heart+FVector(FMath::Cos(Angle),FMath::Sin(Angle),.12)*Wide;
            }
            for (int32 K=0;K<5;++K)
            {
                const int32 L=(K+1)%5;
                const FVector Out=(Rim[K]+Rim[L])*.5-Heart;
                const FVector Upper[3]={Rim[K],Rim[L],Heart+FVector(0.0,0.0,.75*Wide)};
                const FVector Lower[3]={Rim[K],Rim[L],Heart-FVector(0.0,0.0,.6*Wide)};
                Sheet.Facet(Upper,3,Out+FVector::UpVector,Petal*(.88f+.16f*Unit(Dice,170+K)));
                Sheet.Facet(Lower,3,Out-FVector::UpVector,Petal*.72f);
            }
        }
    }

    // Ribbed scallop lying on the beach. Hinge and rim sit below the ground plane.
    static void Fan(FSheet& Sheet,const FCorner& Here,const FVector& Axis,uint32 Dice,double Wide,const FStyle& Style)
    {
        static const FLinearColor Hues[4]={FLinearColor(.94f,.46f,.36f),FLinearColor(.93f,.6f,.66f),FLinearColor(.66f,.5f,.78f),FLinearColor(.97f,.76f,.42f)};
        const FLinearColor Glaze=Frost(Hues[(Dice>>6)%4u],Style);
        const double Turn=FullTurn*Unit(Dice,20);
        const FVector Guide(FMath::Cos(Turn),FMath::Sin(Turn),0.0);
        const FVector Along=(Guide-Axis*FVector::DotProduct(Guide,Axis)).GetSafeNormal();
        const FVector Across=FVector::CrossProduct(Axis,Along);
        const FVector Hinge=Here.Spot-Along*(.5*Wide)-Axis*.3;
        FVector Mid=Hinge,Rim=Hinge;
        for (int32 K=0;K<=6;++K)
        {
            const double Share=K/6.0-.5;
            const double Angle=2.5*Share;
            const bool bRib=(K&1)!=0;
            const FVector Ray=Along*FMath::Cos(Angle)+Across*FMath::Sin(Angle);
            const FVector NextMid=Hinge+Ray*(.62*Wide)+Axis*(Wide*(1.0-4.0*Share*Share)*(bRib ? .36 : .27));
            const FVector NextRim=Hinge+Ray*(Wide*(bRib ? 1.05 : .94))-Axis*.7;
            if (K>0)
            {
                const FVector Inner[3]={Hinge,Mid,NextMid};
                const FVector Outer[4]={Mid,Rim,NextRim,NextMid};
                const float Tone=bRib ? 1.f : .86f;
                Sheet.Facet(Inner,3,Axis,Glaze*Tone);
                Sheet.Facet(Outer,4,Axis,Blend(Glaze,Style.Crest,.55f)*Tone);
            }
            Mid=NextMid;
            Rim=NextRim;
        }
    }

    // Starfish on wet sand: five bent arms with a raised ridge. Tips and pits sit below the ground plane.
    static void Star(FSheet& Sheet,const FCorner& Here,const FVector& Axis,uint32 Dice,double Wide,const FStyle& Style)
    {
        static const FLinearColor Hues[3]={FLinearColor(.95f,.42f,.2f),FLinearColor(.86f,.28f,.34f),FLinearColor(.96f,.68f,.3f)};
        const FLinearColor Skin=Frost(Hues[(Dice>>8)%3u],Style);
        const double Turn=FullTurn*Unit(Dice,20);
        const FVector Guide(FMath::Cos(Turn),FMath::Sin(Turn),0.0);
        const FVector Along=(Guide-Axis*FVector::DotProduct(Guide,Axis)).GetSafeNormal();
        const FVector Across=FVector::CrossProduct(Axis,Along);
        const FVector Heart=Here.Spot+Axis*(.3*Wide);
        for (int32 K=0;K<5;++K)
        {
            const double Angle=FullTurn*K/5.0;
            const double Bent=Angle+.5*(Unit(Dice,30+K)-.5);
            const FVector Tip=Here.Spot+(Along*FMath::Cos(Bent)+Across*FMath::Sin(Bent))*Wide-Axis*.2;
            for (const double Side:{-1.0,1.0})
            {
                const double Gap=Angle+Side*FullTurn/10.0;
                const FVector Pit=Here.Spot+(Along*FMath::Cos(Gap)+Across*FMath::Sin(Gap))*(.36*Wide)-Axis*.5;
                const FVector Flank[3]={Heart,Tip,Pit};
                Sheet.Facet(Flank,3,Axis,Skin*(Side>0.0 ? 1.f : .82f));
            }
        }
    }

    // Blue mussel in a bank on steep rock. The hinge sinks in, the pale lip stands off the face.
    static void Mussel(FSheet& Sheet,const FCorner& Here,const FVector& Axis,uint32 Dice,double Wide)
    {
        const FVector Climb=(FVector::UpVector-Axis*Axis.Z).GetSafeNormal(UE_SMALL_NUMBER,FVector::ForwardVector);
        const FVector Level=FVector::CrossProduct(Axis,Climb);
        const double Roll=1.5*(Unit(Dice,20)-.5);
        const FVector Along=Climb*FMath::Cos(Roll)+Level*FMath::Sin(Roll);
        const FVector Across=FVector::CrossProduct(Axis,Along);
        const FLinearColor Blue=FLinearColor(.24f,.28f,.42f)*(.85f+.3f*Unit(Dice,21));
        const FVector Hinge=Here.Spot-Along*(.55*Wide)-Axis*.3;
        const FVector Lip=Here.Spot+Along*(.6*Wide)+Axis*(.5*Wide);
        const FVector Left=Here.Spot-Across*(.42*Wide)+Along*(.2*Wide)-Axis*.3;
        const FVector Right=Here.Spot+Across*(.42*Wide)+Along*(.2*Wide)-Axis*.3;
        const FVector West[3]={Hinge,Left,Lip};
        const FVector East[3]={Hinge,Right,Lip};
        const FVector Mouth[3]={Left,Right,Lip};
        Sheet.Facet(West,3,Axis-Across,Blue);
        Sheet.Facet(East,3,Axis+Across,Blue*.8f);
        Sheet.Facet(Mouth,3,Axis+Along,Blend(Blue,FLinearColor(.7f,.72f,.78f),.5f));
    }

    static double Hold(double Value,double Step)
    {
        return Step<-1.e-9 ? FMath::Clamp(Value/-Step,0.0,1.0) : 1.0;
    }

    static void Tuft(FSheet& Sheet,const FCorner (&Corner)[3],const FCorner& Here,double B,double D,uint32 Dice,float Green,float Swell,const FStyle& Style)
    {
        const FVector E1=Corner[1].Spot-Corner[0].Spot;
        const FVector E2=Corner[2].Spot-Corner[0].Spot;
        const double Area=E1.X*E2.Y-E2.X*E1.Y;
        const double Gust=.6+1.1*Drift(Here.Spot,.0045,1.3);
        const FVector Wind(FMath::Cos(Gust),FMath::Sin(Gust),0.0);
        const FLinearColor Growth=Blend(Style.Straw,Blend(Style.Leaf,Style.Tip,Unit(Dice,5)),Green);
        const FLinearColor Low=Blend(Here.Dye,Growth,.32f)*.76f;
        const double Grown=7.5+5.0*Unit(Dice,6)+3.0*Swell;
        const int32 Count=4+static_cast<int32>(2.99f*Unit(Dice,7))+(Swell>.6f ? 1 : 0);
        for (int32 K=0;K<Count;++K)
        {
            const double Angle=FullTurn*(K+.7*Unit(Dice,80+K))/Count;
            const FVector Splay(FMath::Cos(Angle),FMath::Sin(Angle),0.0);
            const double Spread=Unit(Dice,90+K);
            const FVector Step=Splay*(1.0+6.2*Spread*Spread);
            const double DB=(Step.X*E2.Y-E2.X*Step.Y)/Area;
            const double DD=(E1.X*Step.Y-Step.X*E1.Y)/Area;
            const double Stay=FMath::Min3(Hold(B,DB),Hold(D,DD),Hold(1.0-B-D,-DB-DD));
            const FVector Root=Here.Spot+(E1*DB+E2*DD)*Stay-FVector(0.0,0.0,1.1);
            const double Tall=Grown*(1.0-.42*Spread)*(.74+.26*Unit(Dice,100+K));
            const FVector Lean=(Wind*.55+Splay*(.3+.3*Spread))*(Tall*(.45+.45*Unit(Dice,110+K)));
            const FLinearColor Sunlit=Blend(Growth,Style.Tip,.4f*Green*Unit(Dice,140+K));
            const FLinearColor High=Blend(Here.Dye,Sunlit,.8f)*(.9f+.2f*Unit(Dice,120+K));
            Blade(Sheet,Root,Lean,Tall,.8+.5*Unit(Dice,130+K),Low,High,Spread<.5 ? 3 : 2);
        }
        const float Garden=FMath::SmoothStep(.02f,.3f,Drift(Here.Spot,.0068,44.2));
        if (Unit(Dice,9)<.5f*Garden*Green) Thrift(Sheet,Here,Wind,Dice,Grown,Low,Style);
    }

    // Weathered stone: a rounded lump with smooth normals, dented by the dice. The skirt sinks into the ground.
    static void Boulder(FSheet& Sheet,const FCorner& Here,const FVector& Axis,uint32 Dice,double Wide,double Tall,float Wet,const FStyle& Style,float Chalk=1.f)
    {
        constexpr int32 MaxSides=10,MaxRings=4;
        const double Turn=FullTurn*Unit(Dice,20);
        const FVector Guide=FMath::Abs(Axis.Z)<.85 ? FVector::UpVector : FVector(FMath::Cos(Turn),FMath::Sin(Turn),0.0);
        const FVector Along=FVector::CrossProduct(Axis,Guide).GetSafeNormal();
        const FVector Across=FVector::CrossProduct(Along,Axis);
        const FLinearColor Flank=Blend(Here.Dye,Style.Strata[(Dice>>4)%3u],.64f*Chalk)*Wet;
        const FLinearColor Cap=Blend(Flank,Style.Crest*Wet,Style.Dust*Chalk);
        // Chips stay cheap, only stones that are seen from close by get the full outline.
        const bool bLarge=Wide>4.0;
        const int32 Sides=bLarge ? MaxSides : 7;
        const int32 Rings=bLarge ? MaxRings : 3;
        const double Slim=.62+.3*Unit(Dice,21);
        const double Lift=Tall*(.95+.35*Unit(Dice,22));
        const double Waves[3]={FullTurn*Unit(Dice,23),FullTurn*Unit(Dice,24),FullTurn*Unit(Dice,25)};
        const FVector Lean=(Along*(Unit(Dice,26)-.5)+Across*(Unit(Dice,27)-.5))*(.3*Wide);
        FVector Spots[MaxRings][MaxSides],Normals[MaxRings][MaxSides];
        const FVector Crown=Here.Spot+Axis*Lift+Lean;
        for (int32 J=0;J<Rings;++J)
        {
            // Quarter circle, flattened a little on top. The lowest ring lies below the surface.
            const double Pitch=J==0 ? -.35 : .5*UE_DOUBLE_PI*(J-.55)/(Rings-.55);
            const double Girth=J==0 ? .96 : FMath::Pow(FMath::Cos(Pitch),.75);
            const double Height=J==0 ? -.3*Wide : Lift*FMath::Pow(FMath::Sin(Pitch),.85);
            for (int32 K=0;K<Sides;++K)
            {
                const double Angle=Turn+FullTurn*(K+.5*(J&1))/Sides;
                const double Dent=1.0+.13*FMath::Sin(2.0*Angle+Waves[0])+.08*FMath::Sin(3.0*Angle+Waves[1]+1.7*J)+.05*FMath::Sin(5.0*Angle+Waves[2]-2.3*J);
                Spots[J][K]=Here.Spot+(Along*FMath::Cos(Angle)+Across*(Slim*FMath::Sin(Angle)))*(Wide*.92*Girth*Dent)
                    +Axis*(Height*(1.0+.14*FMath::Sin(Angle+Waves[1])))+Lean*FMath::Max(0.0,Height/Lift);
                Normals[J][K]=FVector::ZeroVector;
            }
        }
        FVector Peak=FVector::ZeroVector;
        const auto Press=[](const FVector& A,const FVector& B,const FVector& C,const FVector& Out)
        {
            const FVector Side=FVector::CrossProduct(B-A,C-A);
            return FVector::DotProduct(Side,Out)<0.0 ? -Side : Side;
        };
        for (int32 K=0;K<Sides;++K)
        {
            const int32 L=(K+1)%Sides;
            for (int32 J=1;J<Rings;++J)
            {
                const FVector Out=Spots[J][K]-Here.Spot+Axis*(.2*Wide);
                const FVector Wall=Press(Spots[J-1][K],Spots[J-1][L],Spots[J][K],Out)+Press(Spots[J-1][L],Spots[J][L],Spots[J][K],Out);
                Normals[J-1][K]+=Wall; Normals[J-1][L]+=Wall;
                Normals[J][K]+=Wall; Normals[J][L]+=Wall;
            }
            const FVector Roof=Press(Spots[Rings-1][K],Spots[Rings-1][L],Crown,Axis);
            Normals[Rings-1][K]+=Roof; Normals[Rings-1][L]+=Roof;
            Peak+=Roof;
        }
        const auto Put=[&](const FVector& Spot,const FVector& Raw,float Tone)
        {
            const FVector Normal=Raw.GetSafeNormal(UE_SMALL_NUMBER,Axis);
            // Dust gathers on top, the foot stays dark where the stone meets the ground.
            const float Top=FMath::SmoothStep(.25f,.95f,static_cast<float>(FVector::DotProduct(Normal,Axis)));
            const float Foot=FMath::SmoothStep(-.25f,.45f,static_cast<float>(FVector::DotProduct(Spot-Here.Spot,Axis)/Lift));
            const FLinearColor Dye=Blend(Flank,Cap,Top)*(Tone*(.62f+.38f*Foot));
            return Sheet.Point(Spot,Normal,Sheet.bSoak ? Soak(Dye,Sheet.Weed,Damp(Spot,Sheet.Tide)) : Dye);
        };
        int32 Ids[MaxRings][MaxSides];
        for (int32 J=0;J<Rings;++J)
            for (int32 K=0;K<Sides;++K) Ids[J][K]=Put(Spots[J][K],Normals[J][K],.88f+.2f*Unit(Dice,40+K+MaxSides*J));
        const int32 Tip=Put(Crown,Peak,1.f);
        for (int32 K=0;K<Sides;++K)
        {
            const int32 L=(K+1)%Sides;
            for (int32 J=1;J<Rings;++J)
            {
                const FVector Out=Normals[J-1][K]+Normals[J][K]+Normals[J][L];
                Sheet.Tri(Ids[J-1][K],Ids[J-1][L],Ids[J][L],Out);
                Sheet.Tri(Ids[J-1][K],Ids[J][L],Ids[J][K],Out);
            }
            Sheet.Tri(Ids[Rings-1][K],Ids[Rings-1][L],Tip,Axis);
        }
    }

    static double Reach(const FCorner& Cut,int32 Level,const FStyle& Style)
    {
        const float Steep=1.f-FMath::SmoothStep(.5f,.74f,static_cast<float>(Cut.Normal.Z));
        const float Shelf=FMath::SmoothStep(-.1f,.28f,Drift(Cut.Spot,.0088,Level*5.37+2.1));
        const uint32 Block=Lot(FMath::FloorToInt32(Cut.Spot.X/38.0),FMath::FloorToInt32(Cut.Spot.Y/38.0),static_cast<uint32>(Level));
        const float Bulk=3.4f+4.2f*Unit(Block,3)+2.6f*Drift(Cut.Spot,.071,9.4);
        return Style.Ledge*Steep*Shelf*(1.f-.9f*Verdure(Cut.Dye))*FMath::Max(0.f,Bulk);
    }

    // Ledges are part of the bank: rounded, thinning out at both ends, and drawn with the ground's own material.
    static void Shelve(FSheet& Rock,const FCorner& From,const FCorner& To,int32 Level,const FStyle& Style,const FVector& Face)
    {
        constexpr int32 MaxPieces=10;
        const int32 Pieces=FMath::Clamp(FMath::CeilToInt32(FVector::Dist(From.Spot,To.Spot)/9.0),1,MaxPieces);
        const FLinearColor Vein=Style.Strata[((Level%3)+3)%3];
        FCorner Cuts[MaxPieces+1];
        double Depths[MaxPieces+1];
        for (int32 K=0;K<=Pieces;++K)
        {
            Cuts[K]=Between(From,To,static_cast<double>(K)/Pieces);
            Depths[K]=Cuts[K].Dye.R>Style.Plank*Cuts[K].Dye.G ? 0.0 : FMath::Max(0.0,Reach(Cuts[K],Level,Style)-1.1);
        }
        int32 Old[4]={};
        for (int32 K=0;K<=Pieces;++K)
        {
            const FCorner& Cut=Cuts[K];
            const double Depth=Depths[K];
            // A piece is drawn when either end stands out. Rings that no piece uses are left out.
            const bool bShow=K>0 && FMath::Max(Depths[K-1],Depth)>0.0;
            if (!bShow && (K==Pieces || FMath::Max(Depth,Depths[K+1])<=0.0)) continue;
            const FVector Out=FVector(Cut.Normal.X,Cut.Normal.Y,0.0).GetSafeNormal(UE_SMALL_NUMBER,Face);
            const FVector Climb=(FVector::UpVector-Cut.Normal*Cut.Normal.Z).GetSafeNormal();
            const FVector Base=Cut.Spot-Cut.Normal*.9;
            const FVector Spots[4]=
            {
                Base+Climb*(1.2+.9*Depth)-Cut.Normal,
                Base+Climb*(.4+.4*Depth)+Out*(.7*Depth),
                Base-Climb*(.4+.25*Depth)+Out*Depth,
                Base-Climb*(1.2+.9*Depth)-Cut.Normal
            };
            const FVector Facing[4]={Cut.Normal+Climb*.4,Climb+Out*.6,Out-Climb*.15,Out*.4-Climb};
            const uint32 Chunk=Lot(FMath::FloorToInt32(Cut.Spot.X/19.0),FMath::FloorToInt32(Cut.Spot.Y/19.0),static_cast<uint32>(Level));
            const float Lift=.94f+.12f*Unit(Chunk,4);
            const FLinearColor Front=Blend(Cut.Dye,Vein,.3f*Style.Chalk)*Lift;
            const FLinearColor Shades[4]={Cut.Dye,Blend(Front,Style.Crest*Lift,.6f*Style.Dust*Style.Chalk),Front,Front*.66f};
            int32 Now[4];
            for (int32 V=0;V<4;++V)
            {
                const FLinearColor Dye=Rock.bSoak ? Soak(Shades[V],Rock.Weed,Damp(Spots[V],Rock.Tide)) : Shades[V];
                Now[V]=Rock.Point(Spots[V],Facing[V].GetSafeNormal(UE_SMALL_NUMBER,Face),Dye);
            }
            if (bShow)
                for (int32 V=0;V<3;++V)
                {
                    const FVector Side=Facing[V]+Facing[V+1];
                    Rock.Tri(Old[V],Old[V+1],Now[V+1],Side);
                    Rock.Tri(Old[V],Now[V+1],Now[V],Side);
                }
            for (int32 V=0;V<4;++V) Old[V]=Now[V];
        }
    }

    template<typename FPlant>
    static void Sow(const FCorner (&Corner)[3],int32 U,int32 V,double Pitch,uint32 Salt,const FPlant& Plant)
    {
        const double Ox=Corner[0].Spot[U],Oy=Corner[0].Spot[V];
        const double Ax=Corner[1].Spot[U]-Ox,Ay=Corner[1].Spot[V]-Oy;
        const double Bx=Corner[2].Spot[U]-Ox,By=Corner[2].Spot[V]-Oy;
        const double Area=Ax*By-Bx*Ay;
        if (FMath::Abs(Area)<1.e-4) return;
        const int32 I0=FMath::FloorToInt32((Ox+FMath::Min3(0.0,Ax,Bx))/Pitch);
        const int32 I1=FMath::FloorToInt32((Ox+FMath::Max3(0.0,Ax,Bx))/Pitch);
        const int32 J0=FMath::FloorToInt32((Oy+FMath::Min3(0.0,Ay,By))/Pitch);
        const int32 J1=FMath::FloorToInt32((Oy+FMath::Max3(0.0,Ay,By))/Pitch);
        if (I1-I0>160 || J1-J0>160) return;
        for (int32 I=I0;I<=I1;++I) for (int32 J=J0;J<=J1;++J)
        {
            const uint32 Dice=Lot(I,J,Salt);
            const double Px=(I+static_cast<double>(Unit(Dice,1)))*Pitch-Ox;
            const double Py=(J+static_cast<double>(Unit(Dice,2)))*Pitch-Oy;
            const double B=(Px*By-Bx*Py)/Area;
            const double D=(Ax*Py-Px*Ay)/Area;
            if (B>=0.0 && D>=0.0 && B+D<=1.0) Plant(Dice,B,D);
        }
    }

    static void Grow(const FProcMeshSection& Section,const FTransform& Place,const FStyle& Style,double Tide,int32 Limit,const TSet<uint32>* Known,TSet<uint32>& Roots,FSheet& Sheet,FSheet& Rock)
    {
        Sheet.Tide=Rock.Tide=Tide;
        Sheet.Weed=Rock.Weed=Style.Leaf*.4f;
        const auto Full=[&] { return Sheet.Tris()+(&Rock==&Sheet ? 0 : Rock.Tris())>=Limit; };
        const auto Admit=[&](uint32 Dice,const FVector& Spot)
        {
            const uint32 Mark=Dice^Lot(FMath::RoundToInt32(Spot.Z*.5),FMath::RoundToInt32((Spot.X+Spot.Y)*.5),77u);
            if (Full() || (Known && !Known->Contains(Mark))) return false;
            Roots.Add(Mark);
            return true;
        };
        const TArray<uint32>& Order=Section.ProcIndexBuffer;
        for (int32 K=0;K+2<Order.Num() && !Full();K+=3)
        {
            FCorner Corner[3];
            for (int32 V=0;V<3;++V)
            {
                const FProcMeshVertex& Raw=Section.ProcVertexBuffer[static_cast<int32>(Order[K+V])];
                Corner[V].Spot=Place.TransformPosition(Raw.Position);
                Corner[V].Normal=Place.TransformVectorNoScale(Raw.Normal).GetSafeNormal();
                Corner[V].Dye=Raw.Color.ReinterpretAsLinear();
            }
            FVector Face=FVector::CrossProduct(Corner[2].Spot-Corner[0].Spot,Corner[1].Spot-Corner[0].Spot).GetSafeNormal();
            if (FVector::DotProduct(Face,Corner[0].Normal+Corner[1].Normal+Corner[2].Normal)<0.0) Face=-Face;
            const double Bottom=FMath::Min3(Corner[0].Spot.Z,Corner[1].Spot.Z,Corner[2].Spot.Z);
            const double Top=FMath::Max3(Corner[0].Spot.Z,Corner[1].Spot.Z,Corner[2].Spot.Z);
            if (Face.IsZero() || Face.Z<-.3 || Top<Tide-8.0) continue;
            const auto At=[&Corner](double B,double D)
            {
                const double A=1.0-B-D;
                FCorner Result;
                Result.Spot=Corner[0].Spot*A+Corner[1].Spot*B+Corner[2].Spot*D;
                Result.Normal=(Corner[0].Normal*A+Corner[1].Normal*B+Corner[2].Normal*D).GetSafeNormal();
                Result.Dye=Corner[0].Dye*static_cast<float>(A)+Corner[1].Dye*static_cast<float>(B)+Corner[2].Dye*static_cast<float>(D);
                return Result;
            };

            if (Face.Z<.76)
            {
                for (FCorner& Edge:Corner)
                    Edge.Layer=Edge.Spot.Z+.045*Edge.Spot.X+.03*Edge.Spot.Y+26.0*Drift(FVector(Edge.Spot.X,Edge.Spot.Y,0.0),.0042,6.1);
                const int32 First=FMath::FloorToInt32(FMath::Min3(Corner[0].Layer,Corner[1].Layer,Corner[2].Layer)/BedHeight)-1;
                const int32 Last=FMath::Min(First+14,FMath::FloorToInt32(FMath::Max3(Corner[0].Layer,Corner[1].Layer,Corner[2].Layer)/BedHeight));
                for (int32 Level=First;Level<=Last;++Level)
                {
                    const uint32 Seam=Lot(Level,17,5u);
                    if (Unit(Seam,2)<.18f) continue;
                    const double Height=BedHeight*(Level+.3*Unit(Seam,1));
                    FCorner Cut[2];
                    int32 Found=0;
                    for (int32 V=0;V<3;++V)
                    {
                        const FCorner& From=Corner[V];
                        const FCorner& To=Corner[(V+1)%3];
                        if (Found<2 && (From.Layer<Height)!=(To.Layer<Height))
                            Cut[Found++]=Between(From,To,(Height-From.Layer)/(To.Layer-From.Layer));
                    }
                    if (Found==2 && FMath::Max(Cut[0].Spot.Z,Cut[1].Spot.Z)>Tide-4.0)
                        Shelve(Rock,Cut[0],Cut[1],Level,Style,Face);
                }
            }

            if (Face.Z>.62)
            {
                Sow(Corner,0,1,24.0,11u,[&](uint32 Dice,double B,double D)
                {
                    const FCorner Here=At(B,D);
                    if (Here.Spot.Z<Tide+15.0 || Here.Dye.R>Style.Plank*Here.Dye.G) return;
                    const float Green=Verdure(Here.Dye);
                    const float Swell=FMath::SmoothStep(0.f,.36f,Drift(Here.Spot,.0082,3.7)+.35f*Drift(Here.Spot,.031,8.3));
                    const float Bare=Luma(Here.Dye)>.42f ? Style.Scrub*Swell*Swell : 0.f;
                    const float Clump=FMath::SmoothStep(-.16f,.2f,Drift(Here.Spot,.027,27.4));
                    const float Odds=FMath::Lerp(Bare,Style.Lawn*(.05f+.95f*Swell),Green)*(.3f+.7f*Clump);
                    if (Unit(Dice,3)>=Odds || !Admit(Dice,Here.Spot)) return;
                    Tuft(Sheet,Corner,Here,B,D,Dice,Green,.5f*(Swell+Clump),Style);
                });
                Sow(Corner,0,1,27.0,23u,[&](uint32 Dice,double B,double D)
                {
                    const FCorner Here=At(B,D);
                    const float Bank=FMath::SmoothStep(.08f,.4f,Drift(Here.Spot,.0105,21.7));
                    const float Soil=(Luma(Here.Dye)>.42f ? 1.f : .25f)*(1.f-.7f*Verdure(Here.Dye));
                    const float Odds=Style.Rubble*Bank*Soil*(.55f+static_cast<float>(1.0-Face.Z));
                    if (Here.Spot.Z<Tide+6.0 || Here.Dye.R>Style.Plank*Here.Dye.G) return;
                    if (Unit(Dice,3)>=Odds || !Admit(Dice,Here.Spot)) return;
                    const double Size=Unit(Dice,4);
                    const double Wide=3.2+6.8*Size*Size;
                    Boulder(Sheet,Here,(Face+FVector(0.0,0.0,.6)).GetSafeNormal(),Dice,Wide,1.6+.28*Wide,1.f,Style);
                });
                if (Bottom<Tide+26.0) Sow(Corner,0,1,44.0,61u,[&](uint32 Dice,double B,double D)
                {
                    const FCorner Here=At(B,D);
                    const double Above=Here.Spot.Z-Tide;
                    const float Odds=.6f*FMath::SmoothStep(-.12f,.22f,Drift(Here.Spot,.014,52.6))*(1.f-.8f*Verdure(Here.Dye));
                    if (Above<4.0 || Above>23.0 || Unit(Dice,3)>=Odds || !Admit(Dice,Here.Spot)) return;
                    if (Unit(Dice,8)<.34f) Star(Sheet,Here,Face,Dice,4.4+2.4*Unit(Dice,4),Style);
                    else Fan(Sheet,Here,Face,Dice,4.2+2.6*Unit(Dice,4),Style);
                });
                if (Bottom<Tide+26.0) Sow(Corner,0,1,12.5,37u,[&](uint32 Dice,double B,double D)
                {
                    const FCorner Here=At(B,D);
                    const double Above=Here.Spot.Z-Tide;
                    const float Odds=.62f*FMath::SmoothStep(-.1f,.3f,Drift(Here.Spot,.017,31.1));
                    if (Above<-5.0 || Above>25.0 || Unit(Dice,3)>=Odds || !Admit(Dice,Here.Spot)) return;
                    const double Wide=1.5+2.1*Unit(Dice,4);
                    const float Wet=Sheet.bSoak ? 1.f : 1.f-.3f*FMath::Clamp(static_cast<float>(1.0-Above/14.0),0.f,1.f);
                    Boulder(Sheet,Here,Face,Dice,Wide,.7+.35*Wide,Wet,Style);
                });
            }
            else
            {
                const int32 Lateral=FMath::Abs(Face.X)>FMath::Abs(Face.Y) ? 1 : 0;
                Sow(Corner,Lateral,2,36.0,53u,[&](uint32 Dice,double B,double D)
                {
                    const FCorner Here=At(B,D);
                    const float Bank=FMath::SmoothStep(-.02f,.34f,Drift(Here.Spot,.012,14.9));
                    const float Odds=.55f*Style.Chalk*Style.Ledge*Bank*(1.f-.9f*Verdure(Here.Dye));
                    if (Here.Spot.Z<Tide+2.0 || Here.Dye.R>Style.Plank*Here.Dye.G || Unit(Dice,3)>=Odds || !Admit(Dice,Here.Spot)) return;
                    const double Size=Unit(Dice,4);
                    const double Wide=3.5+6.0*Size*Size;
                    Boulder(Sheet,Here,(Face+FVector(0.0,0.0,.55)).GetSafeNormal(),Dice,Wide,2.0+.25*Wide,1.f,Style,Style.Chalk);
                });
                if (Bottom<Tide+18.0) Sow(Corner,Lateral,2,7.0,71u,[&](uint32 Dice,double B,double D)
                {
                    const FCorner Here=At(B,D);
                    const double Above=Here.Spot.Z-Tide;
                    const float Bank=FMath::SmoothStep(.02f,.26f,Drift(Here.Spot,.021,63.8));
                    const float Odds=.6f*Style.Crust*Bank*(1.f-.9f*Verdure(Here.Dye));
                    if (Above<1.0 || Above>15.0 || Unit(Dice,3)>=Odds || !Admit(Dice,Here.Spot)) return;
                    Mussel(Sheet,Here,Face,Dice,2.4+1.8*Unit(Dice,4));
                });
            }
        }
    }

    static uint32 Fingerprint(const FProcMeshSection& Section)
    {
        const TArray<uint32>& Order=Section.ProcIndexBuffer;
        uint32 H=FCrc::MemCrc32(Order.GetData(),Order.Num()*static_cast<int32>(sizeof(uint32)));
        for (const FProcMeshVertex& Raw:Section.ProcVertexBuffer)
        {
            H=FCrc::MemCrc32(&Raw.Position,sizeof(Raw.Position),H);
            H=FCrc::MemCrc32(&Raw.Normal,sizeof(Raw.Normal),H);
            H=FCrc::MemCrc32(&Raw.Color,sizeof(Raw.Color),H);
        }
        return H;
    }

    static void Strip(FClawTurf& Owner,FClawTurf::FPatch& Patch)
    {
        if (Patch.Mesh) Patch.Mesh->DestroyComponent();
        Patch.Mesh=nullptr;
        Owner.Faces-=Patch.Faces;
        Patch.Faces=0;
        Patch.bStale=true;
    }
}

#if WITH_DEV_AUTOMATION_TESTS
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawTideBandTest,"Clawtillery.Visual.TideBand",EAutomationTestFlags::EditorContext|EAutomationTestFlags::ClientContext|EAutomationTestFlags::ProductFilter)

bool FClawTideBandTest::RunTest(const FString& Parameters)
{
    const ClawShore::FStyle* Style=ClawShore::FindStyle(TEXT("harbor"));
    if (!Style)
    {
        AddError(TEXT("Harbor style is missing."));
        return false;
    }
    FProcMeshSection Shore;
    const auto Slab=[&Shore](double Y,double Run,double Foot,double Head)
    {
        const uint32 Start=static_cast<uint32>(Shore.ProcVertexBuffer.Num());
        const FVector Normal=FVector(Foot-Head,0.0,Run).GetSafeNormal();
        for (int32 K=0;K<4;++K)
        {
            const bool bFar=(K&1)!=0;
            const bool bSide=(K&2)!=0;
            FProcMeshVertex Raw;
            Raw.Position=FVector(bFar ? Run : 0.0,bSide ? Y+600.0 : Y,bFar ? Head : Foot);
            Raw.Normal=Normal;
            Raw.Color=FColor(190,160,120);
            Shore.ProcVertexBuffer.Add(Raw);
        }
        for (const uint32 Step:{0u,1u,2u,1u,3u,2u}) Shore.ProcIndexBuffer.Add(Start+Step);
    };
    Slab(0.0,600.0,-20.0,40.0);
    Slab(700.0,40.0,-20.0,120.0);
    const auto Raise=[&Shore,Style](bool bSoak)
    {
        ClawShore::FSheet Result;
        TSet<uint32> Roots;
        Result.bSoak=bSoak;
        ClawShore::Grow(Shore,FTransform::Identity,*Style,0.0,ClawShore::TileLimit,nullptr,Roots,Result,Result);
        return Result;
    };
    const ClawShore::FSheet Plain=Raise(false);
    const ClawShore::FSheet Band=Raise(true);
    const ClawShore::FSheet Again=Raise(true);
    TestTrue(TEXT("Shore has geometry"),Plain.Tris()>0);
    TestTrue(TEXT("Band is deterministic"),Band.P==Again.P && Band.C==Again.C);
    const bool bSameShape=Plain.P==Band.P && Plain.N==Band.N && Plain.I==Band.I && Plain.C.Num()==Band.C.Num();
    TestTrue(TEXT("Band leaves the geometry unchanged"),bSameShape);
    if (!bSameShape) return false;
    int32 Soaked=0,Strayed=0;
    double Before=0.0,After=0.0;
    for (int32 K=0;K<Plain.P.Num();++K)
    {
        const double Height=Plain.P[K].Z;
        if (Height>=ClawShore::DampRoof && Plain.C[K]!=Band.C[K]) ++Strayed;
        if (Height>ClawShore::DampFloor) continue;
        ++Soaked;
        Before+=ClawShore::Luma(Plain.C[K].ReinterpretAsLinear());
        After+=ClawShore::Luma(Band.C[K].ReinterpretAsLinear());
    }
    TestEqual(TEXT("Vertices above the band keep their colour"),Strayed,0);
    TestTrue(TEXT("Rocks at the waterline are darker"),Soaked>0 && After<.95*Before);
    float Last=1.f;
    bool bFalls=true;
    for (int32 K=-8;K<=44;++K)
    {
        const float Wet=ClawShore::Damp(FVector(123.0,457.0,.5*K),0.0);
        if (Wet>Last) bFalls=false;
        Last=Wet;
    }
    TestTrue(TEXT("Wetness only falls with height and ends dry"),bFalls && Last==0.f);
    TestTrue(TEXT("Without a sea everything stays dry"),ClawShore::Damp(FVector::ZeroVector,-1.e6)==0.f);
    return true;
}
#endif

void AClawStage::ClearTurf()
{
    if (Turf.IsValid())
    {
        for (auto& Pair:Turf->Patches) ClawShore::Strip(*Turf,Pair.Value);
    }
    Turf.Reset();
}

void AClawStage::TendTurf(bool bWanted,const TSet<uint32>& Fresh)
{
    if (Turf.IsValid() && Turf->Site!=Venue) ClearTurf();
    const ClawShore::FStyle* Style=bWanted ? ClawShore::FindStyle(Venue) : nullptr;
    if (!Style || !Solid)
    {
        if (Turf.IsValid())
        {
            for (auto& Pair:Turf->Patches) ClawShore::Strip(*Turf,Pair.Value);
        }
        return;
    }
    if (!Turf.IsValid())
    {
        Turf=MakeShared<FClawTurf>();
        Turf->Site=Venue;
    }
    const bool bBand=ClawShore::TideBand.GetValueOnGameThread()!=0;
    if (Turf->bBand!=bBand)
    {
        for (auto& Pair:Turf->Patches) ClawShore::Strip(*Turf,Pair.Value);
        Turf->bBand=bBand;
    }
    if (!TurfPaint)
    {
        TurfPaint=UMaterialInstanceDynamic::Create(Solid.Get(),this);
        TurfPaint->SetVectorParameterValue(TEXT("Tint"),FLinearColor::White);
        TurfPaint->SetScalarParameterValue(TEXT("Opacity"),1.f);
        TurfPaint->SetScalarParameterValue(TEXT("Coat"),0.f);
        TurfPaint->SetScalarParameterValue(TEXT("Glow"),.05f);
    }
    // A flood lifts the sea without touching a single tile, so its level is read every frame.
    const auto IsSea=[](const FClawSlot* Part) { return Part && Part->Model && (Part->Flags&1)!=0; };
    if (!IsSea(Parts.Find(Turf->Sea)))
    {
        double Widest=-1.0;
        for (const auto& Pair:Parts)
        {
            if (!IsSea(&Pair.Value) || Pair.Value.Model->Bounds.BoxExtent.X<=Widest) continue;
            Widest=Pair.Value.Model->Bounds.BoxExtent.X;
            Turf->Sea=Pair.Key;
        }
    }
    const FClawSlot* Water=Parts.Find(Turf->Sea);
    if (IsSea(Water))
    {
        const double Level=Water->Model->Bounds.Origin.Z+Water->Model->Bounds.BoxExtent.Z;
        // Growth from before the first sea never had a waterline and starts over.
        if (Turf->Tide<-1.e5) for (auto& Pair:Turf->Patches) Pair.Value.Key=0;
        if (FMath::Abs(Level-Turf->Tide)>.25) Turf->Tide=Level;
    }
    for (auto It=Turf->Patches.CreateIterator();It;++It)
    {
        const FClawSlot* Tile=Parts.Find(It.Key());
        if (Tile && Tile->Model && (Tile->Flags&5)==4) continue;
        ClawShore::Strip(*Turf,It.Value());
        It.RemoveCurrent();
    }
    const double Deadline=FPlatformTime::Seconds()+.003;
    ClawShore::FSheet Sheet,Rock;
    Sheet.bSoak=Rock.bSoak=bBand;
    for (const auto& Pair:Parts)
    {
        const FClawSlot& Tile=Pair.Value;
        if (!Tile.Model || (Tile.Flags&5)!=4) continue;
        FClawTurf::FPatch& Patch=Turf->Patches.FindOrAdd(Pair.Key);
        const FTransform Place=Tile.Model->GetComponentTransform();
        const bool bSame=Patch.Key==Tile.Key && Patch.Place.Equals(Place,.01);
        if (!bSame) ClawShore::Strip(*Turf,Patch);
        else if (Fresh.Contains(Tile.Key)) Patch.bStale=true;
        // After a flood only the old roots above the new waterline stay. A bare tile has none to lose.
        const bool bFlood=bSame && Patch.Faces>0 && Patch.Tide!=Turf->Tide;
        if (!Patch.bStale && !bFlood) continue;
        if (FPlatformTime::Seconds()>Deadline)
        {
            // Growth may hang over a fresh crater, so it hides. For a new waterline alone it can wait in view.
            if (Patch.bStale && Patch.Mesh) Patch.Mesh->SetVisibility(false);
            continue;
        }
        const FProcMeshSection* Section=Tile.Model->GetProcMeshSection(0);
        const uint32 Print=Section ? ClawShore::Fingerprint(*Section) : 0u;
        if (bSame && !bFlood && Patch.Mesh && Patch.Print==Print)
        {
            Patch.Mesh->SetVisibility(true);
            Patch.bStale=false;
            continue;
        }

        Turf->Faces-=Patch.Faces;
        Sheet.Reset();
        Rock.Reset();
        TSet<uint32> Roots;
        const int32 Limit=FMath::Min(ClawShore::TileLimit,ClawShore::SiteLimit-Turf->Faces);
        if (Section)
            ClawShore::Grow(*Section,Place,*Style,Turf->Tide,Limit,bSame ? &Patch.Roots : nullptr,Roots,Sheet,Rock);
        Patch.Roots=MoveTemp(Roots);
        Patch.Key=Tile.Key;
        Patch.Place=Place;
        Patch.Print=Print;
        Patch.Tide=Turf->Tide;
        Patch.Faces=Sheet.Tris()+Rock.Tris();
        Patch.bStale=false;
        Turf->Faces+=Patch.Faces;
        if (Patch.Faces==0)
        {
            if (Patch.Mesh) Patch.Mesh->DestroyComponent();
            Patch.Mesh=nullptr;
            continue;
        }
        if (!Patch.Mesh)
        {
            Patch.Mesh=MakeMesh();
            Patch.Mesh->SetVisibleInRayTracing(false);
            Patch.Mesh->SetWorldTransform(FTransform::Identity);
            Patch.Mesh->SetMaterial(0,TurfPaint.Get());
        }
        Patch.Mesh->CreateMeshSection(0,Sheet.P,Sheet.I,Sheet.N,Sheet.Flat,Sheet.Rise,Sheet.Spare,Sheet.Spare,Sheet.C,Sheet.T,false);
        Patch.Mesh->CreateMeshSection(1,Rock.P,Rock.I,Rock.N,Rock.Flat,Rock.Rise,Rock.Spare,Rock.Spare,Rock.C,Rock.T,false);
        Patch.Mesh->SetMaterial(1,Tile.Model->GetMaterial(0));
        Patch.Mesh->SetVisibility(true);
    }
}
