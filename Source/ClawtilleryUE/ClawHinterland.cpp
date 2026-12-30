#include "ClawStage.h"
#include "Components/DirectionalLightComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Math/RandomStream.h"
#include "Misc/AutomationTest.h"
#include "ProceduralMeshComponent.h"
#include <initializer_list>

namespace ClawHinterland
{
    constexpr double SeaSpan=23000.0;
    constexpr double Keel=-300.0;
    // Plans above this one are never built at low quality.
    constexpr int32 LitePlans=6;
    // Low quality also skips every form after Skyline.
    enum class EForm : uint8 { Ridge, Crater, Beacon, Castle, Cloister, Hamlet, Arch, Stacks, Mill, Skyline, Fleet, Viaduct,
        Reef, Outpost, Planet, Pantry, Parlour, Washroom, Suds };
    struct FSite
    {
        const TCHAR* Name;
        int32 Plan, Seed;
        double Flip, Crag, Cliff, Strata, Cap, Woods;
        bool bConifer, bLamps;
        FLinearColor Rock, Cover, Peak, Shore;
    };
    struct FLand { int32 Plan, Depth; EForm Form; double Bearing, Range, Wide, Deep, Rise, Lean; };
    struct FTower { double Along, Girth, Tall, Roof; };
    struct FView
    {
        double Heading=0.0;
        FVector Sunward=FVector::UpVector;
        FLinearColor Air=FLinearColor::White;
        int32 Detail=0;
    };

    static const FSite* Find(const FString& Level)
    {
        static const FSite Sites[]=
        {
            {TEXT("hirnsdorf"),5,179,-1.0,.07,.45,.04,.84,.75,false,false,FLinearColor(.52f,.37f,.19f),FLinearColor(.19f,.32f,.08f),FLinearColor(.41f,.48f,.12f),FLinearColor(.7f,.58f,.26f)},
            {TEXT("casa"),5,119,1.0,.07,.45,.04,.84,.75,false,false,FLinearColor(.51f,.41f,.25f),FLinearColor(.12f,.29f,.08f),FLinearColor(.29f,.48f,.16f),FLinearColor(.67f,.63f,.24f)},
            {TEXT("hdorf"),5,135,-1.0,.09,.47,.05,.79,.68,false,false,FLinearColor(.55f,.34f,.23f),FLinearColor(.16f,.31f,.10f),FLinearColor(.36f,.42f,.11f),FLinearColor(.66f,.55f,.26f)},
            {TEXT("b54"),5,157,1.0,.08,.46,.05,.82,.72,false,false,FLinearColor(.53f,.36f,.22f),FLinearColor(.15f,.31f,.09f),FLinearColor(.34f,.44f,.12f),FLinearColor(.66f,.56f,.26f)},
            {TEXT("tankstelle"),5,223,-1.0,.08,.44,.05,.8,.7,false,false,FLinearColor(.5f,.38f,.25f),FLinearColor(.16f,.32f,.1f),FLinearColor(.33f,.43f,.13f),FLinearColor(.63f,.56f,.3f)},
            {TEXT("graz"),6,181,1.0,.41,.27,.12,.87,.41,false,true,FLinearColor(.46f,.28f,.21f),FLinearColor(.1f,.23f,.16f),FLinearColor(.45f,.34f,.24f),FLinearColor(.64f,.48f,.37f)},
            {TEXT("schloss"),4,193,-1.0,.57,.21,.33,.79,.43,true,true,FLinearColor(.44f,.39f,.39f),FLinearColor(.12f,.2f,.15f),FLinearColor(.31f,.29f,.22f),FLinearColor(.51f,.46f,.42f)},
            {TEXT("weedshop"),6,197,1.0,.18,.46,.03,.69,.27,false,true,FLinearColor(.22f,.17f,.26f),FLinearColor(.06f,.19f,.15f),FLinearColor(.2f,.29f,.18f),FLinearColor(.36f,.28f,.29f)},
            {TEXT("pirates"),0,11,1.0,.35,.34,0.0,.72,.7,false,true,FLinearColor(.34f,.25f,.18f),FLinearColor(.09f,.2f,.06f),FLinearColor(.28f,.3f,.12f),FLinearColor(.62f,.5f,.32f)},
            {TEXT("harbor"),1,23,1.0,.4,.2,.25,.8,.5,false,false,FLinearColor(.36f,.33f,.3f),FLinearColor(.13f,.24f,.07f),FLinearColor(.3f,.32f,.16f),FLinearColor(.6f,.54f,.42f)},
            {TEXT("tavern"),2,37,1.0,.45,.4,.35,.75,.65,true,true,FLinearColor(.33f,.22f,.17f),FLinearColor(.16f,.17f,.06f),FLinearColor(.36f,.25f,.13f),FLinearColor(.5f,.38f,.26f)},
            {TEXT("winter"),3,41,1.0,1.0,.3,0.0,.34,.75,true,true,FLinearColor(.17f,.2f,.27f),FLinearColor(.07f,.12f,.13f),FLinearColor(.78f,.85f,.93f),FLinearColor(.42f,.5f,.58f)},
            {TEXT("abbey"),4,59,1.0,.25,.09,.4,.85,.3,false,true,FLinearColor(.58f,.53f,.46f),FLinearColor(.2f,.2f,.1f),FLinearColor(.33f,.3f,.17f),FLinearColor(.5f,.45f,.38f)},
            {TEXT("backyard"),5,67,1.0,.1,.6,0.0,.8,.8,false,false,FLinearColor(.4f,.34f,.26f),FLinearColor(.17f,.3f,.08f),FLinearColor(.3f,.38f,.13f),FLinearColor(.6f,.55f,.38f)},
            {TEXT("rooftops"),6,73,1.0,.5,.4,0.0,.8,.25,true,true,FLinearColor(.2f,.21f,.29f),FLinearColor(.09f,.12f,.14f),FLinearColor(.22f,.24f,.32f),FLinearColor(.26f,.28f,.34f)},
            {TEXT("market"),6,89,-1.0,.6,.4,0.0,.7,.25,false,true,FLinearColor(.24f,.19f,.27f),FLinearColor(.1f,.11f,.13f),FLinearColor(.27f,.21f,.3f),FLinearColor(.3f,.26f,.32f)},
            {TEXT("aquarium"),7,101,1.0,.3,.35,0.0,.8,.45,false,false,FLinearColor(.58f,.45f,.39f),FLinearColor(.12f,.29f,.19f),FLinearColor(.44f,.46f,.3f),FLinearColor(.78f,.69f,.52f)},
            {TEXT("orbit"),8,113,1.0,.9,.3,0.0,.75,0.0,false,true,FLinearColor(.26f,.24f,.33f),FLinearColor(.35f,.32f,.42f),FLinearColor(.55f,.52f,.63f),FLinearColor(.2f,.19f,.27f)},
            {TEXT("kitchen"),9,127,1.0,.2,.4,0.0,.8,0.0,false,false,FLinearColor(.5f,.44f,.36f),FLinearColor(.5f,.44f,.36f),FLinearColor(.6f,.54f,.44f),FLinearColor(.7f,.64f,.54f)},
            {TEXT("lounge"),10,131,1.0,.2,.4,0.0,.8,0.0,false,true,FLinearColor(.36f,.24f,.2f),FLinearColor(.36f,.24f,.2f),FLinearColor(.46f,.32f,.26f),FLinearColor(.5f,.38f,.3f)},
            {TEXT("bath"),11,149,1.0,.2,.4,0.0,.8,0.0,false,false,FLinearColor(.6f,.68f,.72f),FLinearColor(.6f,.68f,.72f),FLinearColor(.8f,.84f,.86f),FLinearColor(.8f,.84f,.86f)},
        };
        for (const FSite& Site:Sites) if (Level.Contains(Site.Name)) return &Site;
        return nullptr;
    }

    static double Wave(double X,double Y) { return FMath::PerlinNoise2D(FVector2D(X,Y)); }
    static double Roll(const FRandomStream& Dice,double Low,double High) { return Low+(High-Low)*Dice.GetFraction(); }
    static FLinearColor Blend(const FLinearColor& A,const FLinearColor& B,double T)
    {
        return A+(B-A)*static_cast<float>(FMath::Clamp(T,0.0,1.0));
    }
    static FColor Encode(const FLinearColor& Shade)
    {
        const auto Byte=[](float Value) { return static_cast<uint8>(FMath::RoundToInt(255.f*FMath::Sqrt(FMath::Clamp(Value,0.f,1.f)))); };
        return FColor(Byte(Shade.R),Byte(Shade.G),Byte(Shade.B),255);
    }

    struct FSheet
    {
        TArray<FVector> Points,Normals;
        TArray<FColor> Paints;
        TArray<int32> Corners;
        void Add(const FVector& Point,const FLinearColor& Shade)
        {
            Points.Add(Point);
            Normals.Add(FVector::ZeroVector);
            Paints.Add(Encode(Shade));
        }
        void Face(int32 A,int32 B,int32 C)
        {
            const FVector Out=FVector::CrossProduct(Points[C]-Points[A],Points[B]-Points[A]);
            if (Out.SizeSquared()<1.0 || FMath::Max3(Points[A].Z,Points[B].Z,Points[C].Z)<Keel) return;
            Normals[A]+=Out;
            Normals[B]+=Out;
            Normals[C]+=Out;
            Corners.Append({A,B,C});
        }
        void Stitch(int32 Start,int32 Across,int32 Rows,bool bLoop)
        {
            const int32 Last=bLoop ? Across : Across-1;
            for (int32 Row=0;Row+1<Rows;++Row)
                for (int32 Column=0;Column<Last;++Column)
                {
                    const int32 A=Start+Row*Across+Column;
                    const int32 B=Start+Row*Across+(Column+1)%Across;
                    Face(A,B,A+Across);
                    Face(B,B+Across,A+Across);
                }
        }
    };

    static FLinearColor Veil(const FView& View,const FLinearColor& Shade,int32 Depth,double Low)
    {
        // Crisp crests over misty feet; distant layers also lose saturation.
        static constexpr double Base[]={.07,.3,.55};
        static constexpr double Bank[]={.14,.28,.36};
        const float Grey=.3f*Shade.R+.59f*Shade.G+.11f*Shade.B;
        const FLinearColor Muted=Blend(Shade,FLinearColor(Grey,Grey,Grey),.16*Depth);
        return Blend(Muted,View.Air,Base[Depth]+Bank[Depth]*Low*Low);
    }

    static FVector Spot(const FLand& Land,double Angle,double Along,double Out,double Z)
    {
        const double Yaw=Angle+Along/Land.Range;
        const double Reach=Land.Range+Out;
        return FVector(Reach*FMath::Cos(Yaw),Reach*FMath::Sin(Yaw),Z);
    }

    static double Relief(const FSite& Site,const FLand& Land,double X,double Y,double Phase)
    {
        const double Unit=FMath::Min(Land.Rise,.42*Land.Wide);
        const double U=X*Land.Wide/Unit+Phase;
        const double V=Y*Land.Deep/Unit-.37*Phase;
        const double R=FMath::Sqrt(X*X+Y*Y);
        const double Inner=1.0-1.35*R*R-.34*Wave(.8*U,.8*V);
        if (Inner<=0.0) return FMath::Max(1400.0*Inner,Keel-100.0);
        const double Shelf=FMath::SmoothStep(0.0,Site.Cliff,Inner);
        double Height=0.0;
        if (Land.Form==EForm::Crater)
        {
            const double Gully=R*(1.0+.16*Wave(1.9*U,1.9*V));
            Height=FMath::Min(1.2*FMath::Pow(FMath::Max(0.0,1.0-1.08*Gully),1.6),.92);
            Height-=.14*(1.0-FMath::SmoothStep(.02,.12,R));
        }
        else if (Land.Form==EForm::Skyline || Land.Form==EForm::Outpost)
        {
            Height=.1+.08*Wave(.7*U,.7*V);
        }
        else
        {
            const double Ridge=FMath::Square(FMath::Max(0.0,1.0-1.9*FMath::Abs(Wave(.62*U,.62*V))));
            const double Spur=FMath::Max(0.0,1.0-1.9*FMath::Abs(Wave(1.7*U+9.5,1.7*V)));
            const double Soft=.62+.55*Wave(.55*U+4.5,.55*V)+.14*Wave(1.6*U,1.6*V);
            const double Bulk=FMath::Exp(-2.2*FMath::Square(X-Land.Lean)-1.5*FMath::Square(Y-.1));
            Height=FMath::Lerp(Soft,.42+.4*Ridge+.25*Ridge*Spur,Site.Crag)*(.28+.8*Bulk);
        }
        if (Site.Strata>0.0)
        {
            const double Level=5.0*Height;
            const double Tread=FMath::FloorToDouble(Level);
            Height=FMath::Lerp(Height,(Tread+FMath::SmoothStep(.3,.8,Level-Tread))/5.0,Site.Strata);
        }
        return Shelf*(Land.Rise*Height+80.0);
    }

    // Patchwork of farmland, one crop per wobbly plot.
    static const FLinearColor& Field(const FVector& Point)
    {
        static const FLinearColor Crops[]={FLinearColor(.44f,.35f,.12f),FLinearColor(.2f,.34f,.09f),FLinearColor(.28f,.21f,.36f),FLinearColor(.33f,.37f,.13f)};
        const double Plot=FMath::FloorToDouble(Point.X/540.0+.6*Wave(.0011*Point.X,.0011*Point.Y));
        const double Strip=FMath::FloorToDouble(Point.Y/430.0+.6*Wave(.0013*Point.Y,.0013*Point.X));
        return Crops[FMath::Clamp(FMath::FloorToInt32(4.0*FMath::Frac(.618034*Plot+.754878*Strip)),0,3)];
    }

    static void Paint(FSheet& Sheet,int32 Start,const FSite& Site,const FView& View,int32 Depth,double Rise)
    {
        const double Beach=FMath::Min(110.0,.14*Rise);
        for (int32 Index=Start;Index<Sheet.Points.Num();++Index)
        {
            const FVector Point=Sheet.Points[Index];
            const FVector Normal=Sheet.Normals[Index].GetSafeNormal();
            const double Tall=Point.Z/Rise;
            const double Mottle=Wave(.0021*Point.X+.0013*Point.Z,.0021*Point.Y-.0013*Point.Z);
            const double Band=FMath::Sin(.021*Point.Z+5.0*Mottle);
            FLinearColor Shade=Site.Rock*static_cast<float>(.92+.12*Band+.3*Mottle);
            Shade=Blend(Shade,Site.Cover,FMath::SmoothStep(.48,.74,Normal.Z+.2*Mottle));
            const double Crown=FMath::SmoothStep(Site.Cap-.12,Site.Cap+.14,Tall+.22*Mottle);
            Shade=Blend(Shade,Site.Peak,Crown*FMath::SmoothStep(.22,.5,Normal.Z+.15*Mottle));
            if (Site.Plan==5 && View.Detail>0 && Depth<2)
                Shade=Blend(Shade,Field(Point),.6*FMath::SmoothStep(.8,.93,Normal.Z)*FMath::SmoothStep(Beach,2.0*Beach,Point.Z));
            Shade=Blend(Shade,Site.Shore,1.0-FMath::SmoothStep(.3*Beach,Beach,Point.Z));
            if (Point.Z<.3*Beach) Shade=Shade*.62f;
            // Three grouped values, warm light against cool shadow.
            const double Lit=FVector::DotProduct(Normal,View.Sunward)+.16*Mottle;
            const double Plane=.35*FMath::SmoothStep(-.35,.1,Lit)+.65*FMath::SmoothStep(.18,.62,Lit);
            Shade=Shade*Blend(FLinearColor(.72f,.8f,.96f),FLinearColor(1.22f,1.1f,.92f),Plane);
            Sheet.Paints[Index]=Encode(Veil(View,Shade,Depth,1.0-FMath::Clamp(Tall+.12*Mottle,0.0,1.0)));
        }
    }

    static void Ring(FSheet& Sheet,const FVector& Hub,const FVector& Right,const FVector& Fore,int32 Sides,double Rough,double Phase,const FLinearColor& Shade)
    {
        for (int32 Side=0;Side<Sides;++Side)
        {
            const double Angle=-2.0*UE_DOUBLE_PI*Side/Sides;
            const double C=FMath::Cos(Angle);
            const double S=FMath::Sin(Angle);
            const double Bump=1.0+Rough*Wave(1.3*C+Phase,1.3*S+.004*Hub.Z);
            Sheet.Add(Hub+(Right*C+Fore*S)*Bump,Shade);
        }
    }

    static void Turn(FSheet& Sheet,const FVector& Foot,double Girth,double Tall,int32 Sides,std::initializer_list<FVector2D> Outline,const FLinearColor& Shade)
    {
        const int32 Start=Sheet.Points.Num();
        for (const FVector2D& Knot:Outline)
            Ring(Sheet,Foot+FVector(0.0,0.0,Tall*Knot.Y),FVector(Girth*Knot.X,0.0,0.0),FVector(0.0,Girth*Knot.X,0.0),Sides,0.0,0.0,Shade);
        Sheet.Stitch(Start,Sides,static_cast<int32>(Outline.size()),true);
    }

    // Turn() around any unit axis, shaded from foot to tip.
    static void Spin(FSheet& Sheet,const FVector& Foot,const FVector& Axis,double Girth,double Tall,int32 Sides,std::initializer_list<FVector2D> Outline,const FLinearColor& Low,const FLinearColor& High)
    {
        const FVector Right=FVector::CrossProduct(Axis,FMath::Abs(Axis.Z)<.9 ? FVector::UpVector : FVector::ForwardVector).GetSafeNormal();
        const FVector Fore=FVector::CrossProduct(Axis,Right);
        const int32 Start=Sheet.Points.Num();
        for (const FVector2D& Knot:Outline)
            Ring(Sheet,Foot+Axis*(Tall*Knot.Y),Right*(Girth*Knot.X),Fore*(Girth*Knot.X),Sides,0.0,0.0,Blend(Low,High,Knot.Y));
        Sheet.Stitch(Start,Sides,static_cast<int32>(Outline.size()),true);
    }

    // Ellipsoid. Right x Fore must point along Lift, for example Out, Flank and up.
    static void Blob(FSheet& Sheet,const FVector& Hub,const FVector& Right,const FVector& Fore,const FVector& Lift,int32 Sides,const FLinearColor& Low,const FLinearColor& High)
    {
        constexpr int32 Rings=8;
        const int32 Start=Sheet.Points.Num();
        for (int32 Step=0;Step<Rings;++Step)
        {
            const double Share=static_cast<double>(Step)/(Rings-1);
            const double Pitch=UE_DOUBLE_PI*(Share-.5);
            Ring(Sheet,Hub+Lift*FMath::Sin(Pitch),Right*FMath::Cos(Pitch),Fore*FMath::Cos(Pitch),Sides,0.0,0.0,Blend(Low,High,Share));
        }
        Sheet.Stitch(Start,Sides,Rings,true);
    }

    // Bent tube from one angle up to a larger one, used for handles.
    static void Hoop(FSheet& Sheet,const FVector& Hub,const FVector& Across,const FVector& Lift,double From,double To,double Thick,const FLinearColor& Shade)
    {
        constexpr int32 Rings=9;
        const int32 Start=Sheet.Points.Num();
        const FVector Fore=FVector::CrossProduct(Lift,Across).GetSafeNormal()*Thick;
        for (int32 Step=0;Step<Rings;++Step)
        {
            const double Bow=FMath::Lerp(From,To,static_cast<double>(Step)/(Rings-1));
            const FVector Ray=Across*FMath::Cos(Bow)+Lift*FMath::Sin(Bow);
            Ring(Sheet,Hub+Ray,Ray.GetSafeNormal()*Thick,Fore,6,0.0,0.0,Shade);
        }
        Sheet.Stitch(Start,6,Rings,true);
    }

    // Broken foam collar along the waterline of all faces from First on. Its outer edge dives
    // below the surface, so the swell always cuts it into an uneven line.
    static void Surf(FSheet& Sheet,int32 First,const FSite& Site,const FView& View,int32 Depth,double Scale)
    {
        if (View.Detail<1 || Site.Plan==8) return;
        constexpr double Line=4.0;
        const FLinearColor Foam=Veil(View,FLinearColor(.8f,.87f,.9f),Depth,.25);
        const int32 Last=Sheet.Corners.Num();
        for (int32 K=First;K+2<Last;K+=3)
        {
            FVector Cut[2]={FVector::ZeroVector,FVector::ZeroVector};
            FVector Away[2]={FVector::ZeroVector,FVector::ZeroVector};
            int32 Found=0;
            for (int32 Edge=0;Edge<3 && Found<2;++Edge)
            {
                const int32 A=Sheet.Corners[K+Edge];
                const int32 B=Sheet.Corners[K+(Edge+1)%3];
                const FVector From=Sheet.Points[A];
                const FVector To=Sheet.Points[B];
                if ((From.Z<Line)==(To.Z<Line)) continue;
                const double Share=(Line-From.Z)/(To.Z-From.Z);
                const FVector Lean=Sheet.Normals[A].GetSafeNormal()*(1.0-Share)+Sheet.Normals[B].GetSafeNormal()*Share;
                Cut[Found]=From+(To-From)*Share;
                Away[Found]=Lean.GetSafeNormal2D();
                ++Found;
            }
            if (Found<2) continue;
            const int32 Base=Sheet.Points.Num();
            for (int32 End=0;End<2;++End)
            {
                const double Swash=Scale*(.5+1.2*FMath::Abs(Wave(.0043*Cut[End].X,.0043*Cut[End].Y)));
                Sheet.Add(Cut[End]-Away[End]*(8.0*Scale)+FVector(0.0,0.0,24.0*Swash),Foam);
                Sheet.Add(Cut[End]+Away[End]*(95.0*Swash)-FVector(0.0,0.0,16.0),Foam*.88f);
            }
            const FVector Hub=Sheet.Points[Base];
            const bool bTurn=FVector::CrossProduct(Sheet.Points[Base+2]-Hub,Sheet.Points[Base+1]-Hub).Z<0.0;
            Sheet.Face(Base,bTurn ? Base+2 : Base+1,bTurn ? Base+1 : Base+2);
            Sheet.Face(Base+1,bTurn ? Base+2 : Base+3,bTurn ? Base+3 : Base+2);
            // Even light along the whole collar instead of one tone per facet.
            for (int32 Corner=0;Corner<4;++Corner) Sheet.Normals[Base+Corner]=FVector::UpVector+Away[Corner/2]*.35;
        }
    }

    static void Fir(FSheet& Sheet,const FVector& Foot,double Size,const FLinearColor& Leaf,const FLinearColor& Tip)
    {
        for (int32 Tier=0;Tier<3;++Tier)
            Spin(Sheet,Foot+FVector(0.0,0.0,.27*Size*Tier),FVector::UpVector,Size*(.31-.07*Tier),Size*(.54-.04*Tier),6,{{1.0,-.12},{0.0,1.0}},Leaf,Tip);
    }

    static void Palm(FSheet& Sheet,const FVector& Foot,double Size,double Yaw,const FLinearColor& Bark,const FLinearColor& Leaf)
    {
        constexpr int32 Fronds=7;
        const FVector Up=FVector::UpVector;
        const FVector Sway(FMath::Cos(Yaw),FMath::Sin(Yaw),0.0);
        const FVector Crown=Foot+Sway*(.26*Size)+Up*(.86*Size);
        const FVector Trunk[]={Foot-Up*(.1*Size),Foot+Sway*(.07*Size)+Up*(.45*Size),Crown};
        const int32 Start=Sheet.Points.Num();
        for (int32 Step=0;Step<3;++Step)
        {
            const double Girth=Size*(.045-.01*Step);
            Ring(Sheet,Trunk[Step],FVector(Girth,0.0,0.0),FVector(0.0,Girth,0.0),4,0.0,0.0,Bark);
        }
        Sheet.Stitch(Start,4,3,true);
        for (int32 Frond=0;Frond<Fronds;++Frond)
        {
            const double Turned=Yaw+2.0*UE_DOUBLE_PI*Frond/Fronds;
            const FVector Ray(FMath::Cos(Turned),FMath::Sin(Turned),0.0);
            const FVector Side=FVector::CrossProduct(Up,Ray)*(.085*Size);
            const FVector Bend=Crown+Ray*(.3*Size)+Up*(.1*Size);
            const FVector Tip=Crown+Ray*(.56*Size)-Up*(.16*Size);
            // Upper side first, then the darker underside.
            const FVector Rim[]={Crown,Bend+Side,Tip,Bend-Side};
            const int32 Base=Sheet.Points.Num();
            for (const FVector& Point:Rim) Sheet.Add(Point,Leaf);
            for (const FVector& Point:Rim) Sheet.Add(Point,Leaf*.6f);
            Sheet.Face(Base,Base+1,Base+2);
            Sheet.Face(Base,Base+2,Base+3);
            Sheet.Face(Base+4,Base+6,Base+5);
            Sheet.Face(Base+4,Base+7,Base+6);
        }
    }

    // Waterfall along the steepest way down the finished height grid. Winter turns it to ice.
    // Without an open run to the sea there is none.
    static void Cascade(FSheet& Sheet,const FSite& Site,const FLand& Land,const FView& View,int32 Start,int32 Across,int32 Rows,const FRandomStream& Dice)
    {
        const double CellX=2.0*Land.Wide/(Across-1);
        const double CellY=2.0*Land.Deep/(Rows-1);
        // Same diagonal as Stitch(), so the water hugs the drawn faces.
        const auto Ground=[&Sheet,Start,Across,Rows](const FVector2D& At)
        {
            const double U=FMath::Clamp(At.X,0.0,Across-1.001);
            const double V=FMath::Clamp(At.Y,0.0,Rows-1.001);
            const int32 Column=FMath::FloorToInt32(U);
            const int32 Row=FMath::FloorToInt32(V);
            const double X=U-Column;
            const double Y=V-Row;
            const int32 Corner=Start+Row*Across+Column;
            const FVector East=Sheet.Points[Corner+1];
            const FVector North=Sheet.Points[Corner+Across];
            const bool bLower=X+Y<1.0;
            const FVector Hub=Sheet.Points[bLower ? Corner : Corner+Across+1];
            return bLower ? Hub+(East-Hub)*X+(North-Hub)*Y : Hub+(North-Hub)*(1.0-X)+(East-Hub)*(1.0-Y);
        };
        TArray<FVector2D> Best;
        double Highest=.3*Land.Rise;
        for (int32 Try=0;Try<26;++Try)
        {
            const double Column=(Across-1)*Roll(Dice,.24,.76);
            const double Row=(Rows-1)*Roll(Dice,.24,.5);
            FVector2D At(Column,Row);
            const double Head=Ground(At).Z;
            if (Head<Highest) continue;
            TArray<FVector2D> Course;
            FVector2D Drive(0.0,-1.0);
            for (int32 Step=0;Step<150;++Step)
            {
                Course.Add(At);
                const double Height=Ground(At).Z;
                if (Height<4.0) break;
                const FVector2D East(.3,0.0);
                const FVector2D North(0.0,.3);
                const double SlopeX=(Ground(At+East).Z-Ground(At-East).Z)/(.6*CellX);
                const double SlopeY=(Ground(At+North).Z-Ground(At-North).Z)/(.6*CellY);
                Drive=(Drive*.5+FVector2D(-SlopeX,-SlopeY).GetSafeNormal()).GetSafeNormal();
                const FVector2D Next=At+FVector2D(24.0*Drive.X/CellX,24.0*Drive.Y/CellY);
                if (Ground(Next).Z>Height+6.0) break;
                At=Next;
            }
            if (Course.Num()<8 || Ground(Course.Last()).Z>=4.0) continue;
            Highest=Head;
            Best=MoveTemp(Course);
        }
        if (Best.IsEmpty()) return;

        const double Scale=Land.Range/11000.0;
        const FLinearColor Water=Site.Peak.B>.8f ? FLinearColor(.58f,.78f,.93f) : FLinearColor(.72f,.85f,.9f);
        const int32 First=Sheet.Points.Num();
        const int32 Last=Best.Num()-1;
        for (int32 Step=0;Step<=Last;++Step)
        {
            const FVector2D Way=Best[FMath::Min(Step+1,Last)]-Best[FMath::Max(Step-1,0)];
            const FVector2D Course=FVector2D(Way.X*CellX,Way.Y*CellY).GetSafeNormal();
            const double Half=Scale*(9.0+24.0*Step/Last)*(1.0+.5*Wave(.31*Step,.7));
            const FVector2D Bank(Half*Course.Y/CellX,-Half*Course.X/CellY);
            for (int32 Lane=-1;Lane<=1;++Lane)
            {
                const FVector Bed=Ground(Best[Step]+Bank*static_cast<double>(Lane));
                const FVector Lift=(FVector::UpVector-Bed.GetSafeNormal2D())*(Lane==0 ? 13.0 : 7.0);
                const float Streak=static_cast<float>((Lane==0 ? 1.06 : .86)+.16*Wave(.47*Step,3.7*Lane+.4));
                Sheet.Add(Bed+Lift,Veil(View,Water*Streak,Land.Depth,1.0-FMath::Clamp(Bed.Z/Land.Rise,0.0,1.0)));
            }
        }
        Sheet.Stitch(First,3,Last+1,false);
        const FVector Pool=Ground(Best[Last]);
        Turn(Sheet,FVector(Pool.X,Pool.Y,0.0),70.0*Scale,30.0*Scale,8,{{1.0,-.6},{.8,.4},{.45,.9},{0.0,1.0}},Veil(View,FLinearColor(.82f,.89f,.92f),Land.Depth,.2));
    }

    static void Needle(FSheet& Sheet,const FSite& Site,const FView& View,const FVector& Foot,double Girth,double Rise,double Phase,int32 Depth)
    {
        constexpr int32 Rings=8;
        const int32 Start=Sheet.Points.Num();
        const int32 Sides=View.Detail>0 ? 9 : 7;
        for (int32 Step=0;Step<Rings;++Step)
        {
            const double T=static_cast<double>(Step)/(Rings-1);
            const double Z=FMath::Lerp(-260.0,Rise,T);
            const double Notch=1.0-.2*FMath::Exp(-FMath::Square((Z-50.0)/110.0));
            const double R=Girth*(1.0-.28*T)*FMath::Sqrt(FMath::Max(0.0,1.0-FMath::Pow(T,5.0)))*Notch;
            Ring(Sheet,Foot+FVector(.22*Girth*T,0.0,Z),FVector(R,0.0,0.0),FVector(0.0,R,0.0),Sides,.32,Phase,Site.Rock);
        }
        const int32 Rim=Sheet.Corners.Num();
        Sheet.Stitch(Start,Sides,Rings,true);
        Paint(Sheet,Start,Site,View,Depth,Rise);
        Surf(Sheet,Rim,Site,View,Depth,1.0);
    }

    static void Span(FSheet& Sheet,const FSite& Site,const FLand& Land,const FView& View,double Angle,double Phase)
    {
        constexpr int32 Rings=17;
        const int32 Start=Sheet.Points.Num();
        const int32 Sides=View.Detail>0 ? 10 : 7;
        const FVector Out(FMath::Cos(Angle),FMath::Sin(Angle),0.0);
        const FVector Flank(-Out.Y,Out.X,0.0);
        for (int32 Step=0;Step<Rings;++Step)
        {
            const double Bow=FMath::Lerp(-.3,UE_DOUBLE_PI+.3,static_cast<double>(Step)/(Rings-1));
            const double C=FMath::Cos(Bow);
            const double S=FMath::Sin(Bow);
            const double Thick=Land.Rise*(.15+.15*C*C)*(1.0+.3*C);
            const FVector Hub=Out*Land.Range-Flank*(Land.Wide*C)+FVector(0.0,0.0,.8*Land.Rise*S);
            Ring(Sheet,Hub,(FVector(0.0,0.0,S)-Flank*C)*Thick,Out*(1.5*Thick),Sides,.35,Phase,Site.Rock);
        }
        const int32 Rim=Sheet.Corners.Num();
        Sheet.Stitch(Start,Sides,Rings,true);
        Paint(Sheet,Start,Site,View,Land.Depth,Land.Rise);
        Surf(Sheet,Rim,Site,View,Land.Depth,1.0);
    }

    static void Lantern(FSheet& Lamps,const FVector& Foot,double Size)
    {
        Turn(Lamps,Foot,Size,2.2*Size,4,{{0.0,0.0},{1.0,.3},{1.0,.7},{0.0,1.0}},FLinearColor(1.f,.6f,.22f));
    }

    static void Facet(FSheet& Sheet,std::initializer_list<FVector> Rim,const FLinearColor& Shade)
    {
        const int32 Start=Sheet.Points.Num();
        for (const FVector& Point:Rim) Sheet.Add(Point,Shade);
        for (int32 Index=Start+2;Index<Sheet.Points.Num();++Index) Sheet.Face(Start,Index-1,Index);
    }

    // Broken lamplight on the water, from a shore light towards the stage. The faces are opaque,
    // so the trail thins out in size and keeps its colour.
    static void Glimmer(FSheet& Lamps,const FVector& Source,double Reach,double Broad,const FLinearColor& Shade,const FRandomStream& Dice)
    {
        constexpr int32 Dashes=7;
        const FVector Inward=-Source.GetSafeNormal2D();
        const FVector Side(-Inward.Y,Inward.X,0.0);
        const double Pitch=Reach/Dashes;
        for (int32 Dash=0;Dash<Dashes;++Dash)
        {
            const double Fade=1.0-static_cast<double>(Dash)/Dashes;
            const double Sway=Broad*Roll(Dice,-.5,.5);
            const double Half=Broad*(.25+.75*Fade)*Roll(Dice,.6,1.0);
            const double Long=Pitch*Roll(Dice,.2,.36);
            const FVector Middle=FVector(Source.X,Source.Y,9.0)+Inward*(Pitch*(Dash+.5))+Side*Sway;
            Facet(Lamps,{Middle-Inward*Long,Middle+Side*Half,Middle+Inward*Long,Middle-Side*Half},Shade);
        }
    }

    static void House(FSheet& Sheet,const FVector& Foot,const FVector& Side,const FVector& Back,double Eaves,double Crest,const FLinearColor& Wall,const FLinearColor& Tiles)
    {
        const FVector Up=FVector::UpVector;
        const FVector Outline[]={Foot-Side,Foot+Side,Foot+Side+Up*Eaves,Foot+Up*Crest,Foot-Side+Up*Eaves};
        FVector Front[5],Rear[5];
        for (int32 Index=0;Index<5;++Index)
        {
            Front[Index]=Outline[Index]-Back;
            Rear[Index]=Outline[Index]+Back;
        }
        Facet(Sheet,{Front[0],Front[1],Front[2],Front[3],Front[4]},Wall);
        Facet(Sheet,{Rear[0],Rear[4],Rear[3],Rear[2],Rear[1]},Wall);
        Facet(Sheet,{Front[1],Rear[1],Rear[2],Front[2]},Wall);
        Facet(Sheet,{Front[0],Front[4],Rear[4],Rear[0]},Wall);
        Facet(Sheet,{Front[2],Rear[2],Rear[3],Front[3]},Tiles);
        Facet(Sheet,{Front[4],Front[3],Rear[3],Rear[4]},Tiles);
    }

    // Flat painted shape that always faces the playable centre.
    static void Card(FSheet& Sheet,const FVector& Foot,const FVector& Across,double Size,std::initializer_list<FVector2D> Rim,const FLinearColor& Shade)
    {
        const int32 Start=Sheet.Points.Num();
        for (const FVector2D& Knot:Rim) Sheet.Add(Foot+Across*(Size*Knot.X)+FVector(0.0,0.0,Size*Knot.Y),Shade);
        for (int32 Index=Start+2;Index<Sheet.Points.Num();++Index)
        {
            const FVector Hub=Sheet.Points[Start];
            const FVector Normal=FVector::CrossProduct(Sheet.Points[Index]-Hub,Sheet.Points[Index-1]-Hub);
            const bool bAway=FVector::DotProduct(Normal,Foot)>0.0;
            Sheet.Face(Start,bAway ? Index : Index-1,bAway ? Index-1 : Index);
        }
    }

    // Lit rose window of the minster, eight panes of coloured glass.
    static void Rose(FSheet& Lamps,const FVector& Hub,const FVector& Across,double Size)
    {
        static const FLinearColor Glass[]={FLinearColor(.95f,.16f,.2f),FLinearColor(1.f,.6f,.16f),FLinearColor(.2f,.42f,1.f),FLinearColor(.2f,.78f,.44f)};
        constexpr double Lead=.07;
        for (int32 Pane=0;Pane<8;++Pane)
        {
            const double A=.25*UE_DOUBLE_PI*Pane+Lead;
            const double B=.25*UE_DOUBLE_PI*(Pane+1)-Lead;
            const double M=.5*(A+B);
            Card(Lamps,Hub,Across,Size,{{.3*FMath::Cos(M),.3*FMath::Sin(M)},{.84*FMath::Cos(A),.84*FMath::Sin(A)},{FMath::Cos(M),FMath::Sin(M)},{.84*FMath::Cos(B),.84*FMath::Sin(B)}},Glass[Pane%4]*.8f);
        }
        Card(Lamps,Hub,Across,.2*Size,{{0.0,-1.0},{1.0,0.0},{0.0,1.0},{-1.0,0.0}},Glass[1]);
    }

    static void Casement(FSheet& Sheet,FSheet& Lamps,const FSite& Site,const FLand& Land,const FView& View,const FVector& Sill,const FVector& Across,double Size)
    {
        const double Chance=FMath::Frac(.0371*Sill.X+.0713*Sill.Y+.0137*Sill.Z);
        const bool bLit=Site.bLamps && Chance<.48;
        if (!bLit && View.Detail<2) return;
        const float Flame=static_cast<float>(.55+.9*Chance);
        const FLinearColor Shade=bLit ? FLinearColor(1.f,.46f+.2f*Flame,.13f+.14f*Flame)*Flame : Veil(View,FLinearColor(.1f,.12f,.16f),Land.Depth,.3);
        Card(bLit ? Lamps : Sheet,Sill,Across,Size,{{-1.0,0.0},{1.0,0.0},{1.0,2.4},{0.0,3.1},{-1.0,2.4}},Shade);
    }

    static void Cottage(FSheet& Sheet,FSheet& Lamps,const FSite& Site,const FLand& Land,const FView& View,const FVector& Foot,const FVector& Out,const FVector& Flank,double Girth,const FRandomStream& Dice)
    {
        static const FLinearColor Limes[]={FLinearColor(.68f,.6f,.47f),FLinearColor(.58f,.45f,.33f),FLinearColor(.5f,.52f,.5f)};
        static const FLinearColor Clays[]={FLinearColor(.4f,.15f,.08f),FLinearColor(.3f,.13f,.1f),FLinearColor(.2f,.2f,.25f)};
        const double Yaw=Roll(Dice,-.3,.3);
        const FVector Wide=Flank*FMath::Cos(Yaw)+Out*FMath::Sin(Yaw);
        const FVector Deep=Out*FMath::Cos(Yaw)-Flank*FMath::Sin(Yaw);
        const bool bEave=Dice.GetFraction()<.45f;
        const double Half=Girth*(bEave ? 1.35 : .8);
        const double Thick=Girth*(bEave ? .75 : 1.2);
        const double Eaves=90.0+Girth*Roll(Dice,.95,1.35);
        const double Crest=Eaves+Girth*Roll(Dice,.75,1.05);
        const float Wear=static_cast<float>(Roll(Dice,.84,1.1));
        const FLinearColor Lime=Veil(View,Limes[Dice.RandHelper(3)]*Wear,Land.Depth,.3);
        const FLinearColor Clay=Veil(View,Blend(Clays[Dice.RandHelper(3)]*Wear,Site.Peak,Site.Peak.B>.8f ? .72 : .08),Land.Depth,.2);
        const FVector Base=Foot-FVector(0.0,0.0,90.0);
        if (bEave) House(Sheet,Base,Deep*Thick,Wide*(-Half),Eaves,Crest,Lime,Clay);
        else House(Sheet,Base,Wide*Half,Deep*Thick,Eaves,Crest,Lime,Clay);
        if (View.Detail>0) Turn(Sheet,Base+Wide*(.4*Half)+FVector(0.0,0.0,Eaves),13.0,Crest-Eaves+24.0,4,{{1.0,0.0},{1.0,1.0},{0.0,1.0}},Lime*.7f);
        const FVector Wall=Base-Deep*(Thick+5.0)+FVector(0.0,0.0,Eaves-62.0);
        if (View.Detail<2) Casement(Sheet,Lamps,Site,Land,View,Wall,Wide,13.0);
        else for (const double Bay:{-.46,.46}) Casement(Sheet,Lamps,Site,Land,View,Wall+Wide*(Bay*Half),Wide,13.0);
    }

    static void Ship(FSheet& Sheet,FSheet& Lamps,const FSite& Site,const FLand& Land,const FView& View,const FVector& Foot,const FVector& Bow,double Size,bool bTall)
    {
        const FVector Front=-Foot.GetSafeNormal2D();
        const FVector Rig=Foot+Front*6.0;
        const FVector Sail=Foot+Front*12.0;
        const FLinearColor Cloth=Veil(View,Site.Plan==2 ? FLinearColor(.5f,.2f,.1f) : FLinearColor(.74f,.66f,.52f),Land.Depth,.2);
        const FLinearColor Hull=Veil(View,FLinearColor(.15f,.1f,.08f),Land.Depth,.2);
        if (!bTall)
        {
            Card(Sheet,Foot,Bow,Size,{{-.8,-.16},{.75,-.16},{1.05,.32},{.3,.18},{-.6,.18},{-.95,.28}},Hull);
            Card(Sheet,Rig,Bow,Size,{{-.03,.1},{.03,.1},{.015,1.9},{-.015,1.9}},Hull);
            Card(Sheet,Sail,Bow,Size,{{-.05,.38},{-.05,1.75},{-.62,1.4},{-.8,.34}},Cloth);
            Card(Sheet,Sail,Bow,Size,{{.07,.4},{.95,.38},{.05,1.62}},Cloth*.78f);
            return;
        }
        Card(Sheet,Foot,Bow,Size,{{-.85,-.12},{.8,-.12},{1.0,.28},{.55,.2},{-.45,.2},{-.6,.38},{-1.0,.44}},Hull);
        Card(Sheet,Rig,Bow,Size,{{.88,.2},{1.5,.46},{1.5,.49},{.88,.27}},Hull);
        for (int32 Mast=0;Mast<3;++Mast)
        {
            const double At=.56*Mast-.58;
            const double Tall=Mast==1 ? 1.75 : 1.45;
            Card(Sheet,Rig,Bow,Size,{{At-.016,.1},{At+.016,.1},{At+.009,Tall},{At-.009,Tall}},Hull);
            for (int32 Tier=0;Tier<3;++Tier)
            {
                const double Low=.34+.26*Tall*Tier;
                const double High=Low+.235*Tall;
                const double Yard=.25-.045*Tier;
                Card(Sheet,Sail,Bow,Size,{{At-Yard,Low},{At+Yard,Low},{At+.84*Yard,High},{At-.84*Yard,High}},Cloth*(.8f+.1f*Tier));
            }
        }
        if (Site.bLamps) Lantern(Lamps,Sail-Bow*(.96*Size)+FVector(0.0,0.0,.46*Size),.045*Size);
    }

    static void Moor(FSheet& Sheet,FSheet& Lamps,const FSite& Site,const FLand& Land,const FView& View,double Angle,const FRandomStream& Dice)
    {
        const int32 Boats=View.Detail>1 ? 4 : 2;
        FVector Flagship=FVector::ZeroVector;
        for (int32 Index=0;Index<Boats;++Index)
        {
            const bool bTall=Index==0 && Land.Lean>0.0;
            const double Along=Land.Wide*(.7*Index-.9+Roll(Dice,-.14,.14));
            const double Drift=Land.Wide*Roll(Dice,-.3,.3);
            const double Size=Land.Deep*(bTall ? 2.4 : Roll(Dice,.8,1.15));
            const double Tack=Dice.GetFraction()<.5f ? -1.0 : 1.0;
            const FVector Foot=Spot(Land,Angle,Along,Drift,0.0);
            const FVector Out=Foot.GetSafeNormal2D();
            Ship(Sheet,Lamps,Site,Land,View,Foot,FVector(-Out.Y,Out.X,0.0)*Tack,Size,bTall);
            if (bTall) Flagship=Foot;
        }
        if (Site.bLamps && !Flagship.IsZero()) Glimmer(Lamps,Flagship,1900.0,26.0,FLinearColor(1.f,.58f,.2f)*.45f,Dice);
    }

    static void Quay(FSheet& Sheet,FSheet& Lamps,const FSite& Site,const FLand& Land,const FView& View,double Angle,const FVector& Out,const FVector& Flank,const FRandomStream& Dice)
    {
        const FVector Up=FVector::UpVector;
        const double Half=.3*Land.Wide;
        const double Shoreward=Land.Deep*FMath::Sqrt(FMath::Max(.1,.74-Land.Lean*Land.Lean));
        const FVector Middle=Spot(Land,Angle,Land.Lean*Land.Wide,-Shoreward,-160.0);
        const FLinearColor Stone=Blend(FLinearColor(.46f,.41f,.35f),Site.Rock,.35);
        const FLinearColor Wall=Veil(View,Stone,Land.Depth,.4);
        const FLinearColor Paving=Veil(View,Stone*1.2f,Land.Depth,.3);
        const FLinearColor Dark=Veil(View,FLinearColor(.11f,.09f,.09f),Land.Depth,.3);
        House(Sheet,Middle,Flank*Half,Out*240.0,240.0,244.0,Wall,Paving);
        for (int32 Bay=-3;Bay<=3;++Bay)
            Card(Sheet,Middle-Out*246.0+Flank*(.26*Half*Bay)+Up*150.0,Flank,46.0,{{-1.0,0.0},{1.0,0.0},{1.0,.7},{.5,1.3},{-.5,1.3},{-1.0,.7}},Dark);
        for (const double Plot:{-.74,-.46,-.2,.82})
            Cottage(Sheet,Lamps,Site,Land,View,Middle+Flank*(Plot*Half)+Up*240.0,Out,Flank,Roll(Dice,92.0,116.0),Dice);
        const FVector Crane=Middle-Out*150.0+Flank*(.36*Half)+Up*240.0;
        Card(Sheet,Crane,Flank,200.0,{{-.05,0.0},{.05,0.0},{.05,1.1},{-.05,1.1}},Dark);
        Card(Sheet,Crane,Flank,200.0,{{-.2,.9},{.9,1.5},{.9,1.58},{-.2,1.02}},Dark);
        Ship(Sheet,Lamps,Site,Land,View,Middle-Out*430.0-Flank*(.5*Half)+Up*160.0,Flank,120.0,false);
        Ship(Sheet,Lamps,Site,Land,View,Middle-Out*470.0+Flank*(.7*Half)+Up*160.0,-Flank,105.0,false);
    }

    static void Bridge(FSheet& Sheet,const FSite& Site,const FLand& Land,const FView& View,double Angle,double Phase)
    {
        const FVector Up=FVector::UpVector;
        const FVector Brow(FMath::Cos(Angle+Land.Lean),FMath::Sin(Angle+Land.Lean),0.0);
        const FVector Run(-Brow.Y,Brow.X,0.0);
        const FVector Middle=Spot(Land,Angle,0.0,0.0,0.0);
        const int32 Bays=FMath::Max(3,static_cast<int32>(Land.Wide/190.0));
        const double Pitch=2.0*Land.Wide/Bays;
        const double Open=.37*Pitch;
        const double Deck=.86*Land.Rise;
        const double Spring=.42*Land.Rise;
        const FLinearColor Stone=Blend(FLinearColor(.54f,.48f,.4f),Site.Rock,.4);
        const FLinearColor Front=Veil(View,Stone,Land.Depth,.3);
        const FLinearColor Shaft=Veil(View,Stone*.86f,Land.Depth,.55);
        for (int32 Pier=0;Pier<=Bays;++Pier)
        {
            const double Along=Pitch*Pier-Land.Wide;
            House(Sheet,Middle+Run*Along-Up*200.0,Run*(.5*Pitch-Open),Brow*72.0,Deck+200.0,Deck+204.0,Shaft,Shaft);
            if (Pier==Bays) break;
            for (int32 Step=0;Step<6;++Step)
            {
                const double A=UE_DOUBLE_PI*Step/6.0;
                const double B=UE_DOUBLE_PI*(Step+1)/6.0;
                const double Left=-Open*FMath::Cos(A);
                const double Right=-Open*FMath::Cos(B);
                Card(Sheet,Middle+Run*(Along+.5*Pitch)-Brow*66.0,Run,1.0,{{Left,Spring+Open*FMath::Sin(A)},{Right,Spring+Open*FMath::Sin(B)},{Right,Deck+4.0},{Left,Deck+4.0}},Front);
            }
        }
        House(Sheet,Middle+Up*Deck,Run*(Land.Wide+60.0),Brow*86.0,.14*Land.Rise,.14*Land.Rise+4.0,Front,Front*1.1f);
        for (const double End:{-1.0,1.0})
            Needle(Sheet,Site,View,Middle+Run*(End*(Land.Wide+120.0)),Land.Deep,1.05*Land.Rise,Phase+End,Land.Depth);
    }

    static void Windmill(FSheet& Sheet,const FLand& Land,const FView& View,const FVector& Foot,const FVector& Out,const FVector& Flank)
    {
        constexpr double Girth=120.0;
        constexpr double Tall=560.0;
        constexpr int32 Knots=5;
        static constexpr double Reach[Knots]={0.0,.24,.28,1.0,1.0};
        static constexpr double Broad[Knots]={9.0,9.0,38.0,34.0,0.0};
        static constexpr double Shift[Knots]={0.0,0.0,27.0,23.0,23.0};
        const auto Tone=[&View,&Land](float R,float G,float B) { return Veil(View,FLinearColor(R,G,B),Land.Depth,.3); };
        Turn(Sheet,Foot,Girth,Tall,9,{{1.2,-.3},{1.0,.02},{.68,.78}},Tone(.74f,.69f,.58f));
        Turn(Sheet,Foot,Girth,Tall,9,{{.84,.76},{.76,.88},{0.0,1.04}},Tone(.34f,.17f,.1f));
        const FVector Axle=Foot-Out*(1.05*Girth)+FVector(0.0,0.0,.84*Tall);
        const FLinearColor Cloth=Tone(.8f,.7f,.52f);
        for (int32 Blade=0;Blade<4;++Blade)
        {
            const double Pitch=.5+.5*UE_DOUBLE_PI*Blade;
            const double C=FMath::Cos(Pitch);
            const double S=FMath::Sin(Pitch);
            const FVector Arm=Flank*S+FVector(0.0,0.0,C);
            const FVector Width=FVector(0.0,0.0,S)-Flank*C;
            const int32 Start=Sheet.Points.Num();
            for (int32 Step=0;Step<Knots;++Step)
                Ring(Sheet,Axle+Arm*(340.0*Reach[Step])+Width*Shift[Step],Width*Broad[Step],Out*FMath::Min(Broad[Step],6.0),4,0.0,0.0,Cloth);
            Sheet.Stitch(Start,4,Knots,true);
        }
    }

    static void Quarter(FSheet& Sheet,FSheet& Lamps,const FSite& Site,const FLand& Land,const FView& View,double Angle,const FVector& Out,const FVector& Flank,const FRandomStream& Dice)
    {
        static const FLinearColor Walls[]={FLinearColor(.5f,.4f,.31f),FLinearColor(.4f,.3f,.27f),FLinearColor(.56f,.49f,.38f),FLinearColor(.35f,.33f,.36f)};
        const auto Tone=[&View,&Land](const FLinearColor& Shade) { return Veil(View,Shade,Land.Depth,.3); };
        const FLinearColor Slate=Blend(Site.Rock,FLinearColor(.2f,.09f,.08f),.45);
        const FVector Up=FVector::UpVector;
        const FVector Middle=Spot(Land,Angle,0.0,0.0,-140.0);
        const double Edge=.62*Land.Wide;
        const int32 Lines=View.Detail>0 ? 2 : 1;
        for (int32 Line=0;Line<Lines;++Line)
        {
            const double Offset=(Line==0 ? .16 : -.2)*Land.Deep;
            const double Stature=Line==0 ? 1.0 : .6;
            double Cursor=-Edge;
            while (Cursor<Edge)
            {
                const double Half=Roll(Dice,62.0,104.0);
                const double Along=Cursor+Half;
                const double Swell=1.0-.45*FMath::Square(FMath::Min(1.0,FMath::Abs(Along)/Edge));
                const double Eaves=290.0+Land.Rise*Stature*Swell*Roll(Dice,.3,.58);
                const double Crest=Eaves+Half*Roll(Dice,1.2,1.9);
                const double Flue=Half*Roll(Dice,-.55,.55);
                const FLinearColor Plaster=Blend(Walls[Dice.RandHelper(static_cast<int32>(UE_ARRAY_COUNT(Walls)))],Site.Rock,.35);
                const float Wear=static_cast<float>(Roll(Dice,.82,1.14));
                const bool bLit=Dice.GetFraction()<.5f;
                const double Alley=Dice.GetFraction()<.2f ? 70.0 : 4.0;
                Cursor+=2.0*Half+Alley;
                const FVector Foot=Middle+Flank*Along+Out*Offset;
                House(Sheet,Foot,Flank*Half,Out*110.0,Eaves,Crest,Tone(Plaster*Wear),Tone(Slate*Wear));
                if (View.Detail>0)
                    Turn(Sheet,Foot+Flank*Flue+Up*Eaves,17.0,Crest-Eaves+26.0,4,{{1.0,0.0},{1.0,1.0},{0.0,1.0}},Tone(Plaster*.7f));
                const int32 Floors=View.Detail>1 ? 2 : (bLit ? 1 : 0);
                for (int32 Story=0;Story<Floors;++Story)
                    for (const double Bay:{-.42,.42})
                        Casement(Sheet,Lamps,Site,Land,View,Foot-Out*116.0+Flank*(Bay*Half)+Up*(Eaves-70.0-96.0*Story),Flank,12.0);
            }
        }

        constexpr double Girth=72.0;
        const double Tall=1.7*Land.Rise;
        const FVector Plinth=Middle+Flank*(Land.Lean*Edge)-Out*(.02*Land.Deep)+Up*140.0;
        const FLinearColor Masonry=Tone(Blend(FLinearColor(.52f,.46f,.38f),Site.Rock,.25));
        const FLinearColor Copper=Tone(Slate*.8f);
        Turn(Sheet,Plinth,Girth,Tall,8,{{1.1,-.19},{1.0,.7}},Masonry);
        if (Site.Flip<0.0)
            Turn(Sheet,Plinth,Girth,Tall,8,{{1.25,.68},{1.2,.74},{.8,.75},{.8,.8},{1.08,.85},{.98,.92},{.5,.98},{.1,1.01},{0.0,1.14}},Copper);
        else
            Turn(Sheet,Plinth,Girth,Tall,8,{{1.25,.68},{1.2,.74},{.78,.76},{.7,.86},{.18,.94},{0.0,1.14}},Copper);
        if (Site.bLamps) Lantern(Lamps,Plinth-Out*Girth+Up*(.58*Tall),24.0);
    }

    // Paper lanterns high above the night market.
    static void Festoon(FSheet& Lamps,const FLand& Land,const FView& View,double Angle,const FRandomStream& Dice)
    {
        const int32 Count=8+5*View.Detail;
        for (int32 Index=0;Index<Count;++Index)
        {
            const double Along=Land.Wide*Roll(Dice,-1.2,1.2);
            const double Inset=Land.Deep*Roll(Dice,-1.3,-.2);
            const double Tall=Land.Rise*Roll(Dice,1.7,4.2);
            const double Size=Roll(Dice,13.0,25.0);
            const float Flame=static_cast<float>(Roll(Dice,.5,.9));
            Turn(Lamps,Spot(Land,Angle,Along,Inset,Tall),Size,1.7*Size,6,{{.5,0.0},{1.0,.4},{.86,.85},{0.0,1.0}},FLinearColor(1.f,.5f,.2f)*Flame);
        }
    }

    // Giant corals that break the surface: staghorn, table, brain and tube shapes in turn.
    static void Coral(FSheet& Sheet,const FSite& Site,const FLand& Land,const FView& View,double Angle,const FRandomStream& Dice)
    {
        static const FLinearColor Dyes[]={FLinearColor(.8f,.27f,.27f),FLinearColor(.85f,.46f,.2f),FLinearColor(.62f,.3f,.58f),FLinearColor(.82f,.6f,.36f),FLinearColor(.24f,.52f,.5f)};
        const FVector Up=FVector::UpVector;
        const FLinearColor Pale=Veil(View,FLinearColor(.93f,.83f,.68f),Land.Depth,.1);
        const int32 Count=View.Detail>1 ? 12 : 8;
        const int32 Sides=View.Detail>1 ? 12 : 8;
        for (int32 Index=0;Index<Count;++Index)
        {
            const double Along=Index==0 ? Land.Lean : Roll(Dice,-1.0,1.0);
            const double Inset=Roll(Dice,-1.0,1.0);
            const double Tall=Land.Rise*Roll(Dice,.8,1.1)/(1.0+.22*Index);
            const FVector Foot=Spot(Land,Angle,Along*Land.Wide,Inset*Land.Deep,0.0);
            const FLinearColor Dye=Veil(View,Dyes[Dice.RandHelper(5)],Land.Depth,.25);
            const FLinearColor Tip=Blend(Dye,Pale,.6);
            const int32 Rim=Sheet.Corners.Num();
            if (Index%4==0)
            {
                const FVector Fork=Foot+Up*(.26*Tall);
                Turn(Sheet,Foot,.12*Tall,.3*Tall,7,{{1.7,-.5},{1.1,.4},{.8,1.0}},Dye);
                const int32 Arms=View.Detail>1 ? 7 : 5;
                for (int32 Arm=0;Arm<Arms;++Arm)
                {
                    const double Yaw=2.0*UE_DOUBLE_PI*Arm/Arms+Roll(Dice,-.3,.3);
                    const double Long=Tall*Roll(Dice,.5,.74);
                    const FVector Axis=FVector(.55*FMath::Cos(Yaw),.55*FMath::Sin(Yaw),1.0).GetSafeNormal();
                    const FVector Twig=FVector(.8*FMath::Cos(Yaw+.9),.8*FMath::Sin(Yaw+.9),1.0).GetSafeNormal();
                    Spin(Sheet,Fork,Axis,.075*Tall,Long,6,{{1.0,0.0},{.72,.55},{.46,.93},{0.0,1.0}},Dye,Tip);
                    Spin(Sheet,Fork+Axis*(.45*Long),Twig,.05*Tall,.5*Long,5,{{1.0,0.0},{.6,.9},{0.0,1.0}},Dye,Tip);
                }
            }
            else if (Index%4==1)
            {
                Spin(Sheet,Foot,Up,.62*Tall,.6*Tall,Sides,{{.4,-.4},{.24,.35},{.42,.66},{1.0,.84},{1.03,.92},{.6,.97},{0.0,.99}},Dye,Tip);
                Spin(Sheet,Foot+Up*(.56*Tall),Up,.36*Tall,.34*Tall,Sides,{{.3,0.0},{.3,.4},{1.0,.82},{1.02,.92},{0.0,1.0}},Dye,Tip);
            }
            else if (Index%4==2)
            {
                const FVector Out=Foot.GetSafeNormal2D();
                const FVector Flank(-Out.Y,Out.X,0.0);
                for (const double Side:{-.5,.42})
                    Blob(Sheet,Foot+Flank*(Side*Tall),Out*(.5*Tall),Flank*(.55*Tall),Up*((Side<0.0 ? .5 : .34)*Tall),Sides,Dye,Tip);
            }
            else
            {
                for (int32 Tube=0;Tube<5;++Tube)
                {
                    const double Yaw=1.257*Tube+.4;
                    const FVector Base=Foot+FVector(FMath::Cos(Yaw),FMath::Sin(Yaw),0.0)*(.17*Tall);
                    const FVector Axis=FVector(.16*FMath::Cos(Yaw),.16*FMath::Sin(Yaw),1.0).GetSafeNormal();
                    Spin(Sheet,Base,Axis,.12*Tall,Tall*(.95-.12*Tube),8,{{.7,-.2},{.8,.3},{1.0,.92},{1.04,1.0},{.76,1.0},{.6,.8},{0.0,.7}},Dye,Tip);
                }
            }
            Surf(Sheet,Rim,Site,View,Land.Depth,.7);
        }
    }

    // Research base on a low plate: linked domes, dish, beacon mast and solar wings.
    static void Outpost(FSheet& Sheet,FSheet& Lamps,const FLand& Land,const FView& View,double Angle,const FVector& Out,const FVector& Flank,const FRandomStream& Dice)
    {
        static constexpr double Plots[]={-.5,-.15,.24,.56};
        const auto Tone=[&View,&Land](float R,float G,float B) { return Veil(View,FLinearColor(R,G,B),Land.Depth,.25); };
        const FVector Up=FVector::UpVector;
        const FVector Middle=Spot(Land,Angle,0.0,0.0,165.0);
        const FLinearColor Shell=Tone(.64f,.62f,.7f);
        const FLinearColor Frame=Tone(.2f,.19f,.27f);
        const FLinearColor Cell=Tone(.07f,.14f,.38f);
        const int32 Sides=View.Detail>1 ? 16 : 10;
        FVector Last=FVector::ZeroVector;
        for (int32 Dome=0;Dome<4;++Dome)
        {
            const double Girth=Land.Rise*(Dome==1 ? .46 : Roll(Dice,.22,.32));
            const FVector Foot=Middle+Flank*(Plots[Dome]*Land.Wide)-Out*(Land.Deep*Roll(Dice,.1,.3));
            Turn(Sheet,Foot,Girth,.9*Girth,Sides,{{1.08,-1.6},{1.08,.14},{1.0,.16},{.9,.5},{.62,.82},{.3,.97},{0.0,1.0}},Shell);
            Turn(Lamps,Foot,Girth,.9*Girth,Sides,{{1.1,.04},{1.1,.1}},(Dome&1 ? FLinearColor(.24f,.7f,1.f) : FLinearColor(1.f,.6f,.24f))*.7f);
            const FVector Port=Foot+Up*24.0;
            if (Dome>0) Spin(Sheet,Last,(Port-Last).GetSafeNormal(),26.0,FVector::Dist(Port,Last),8,{{1.0,0.0},{1.0,1.0}},Frame,Frame);
            Last=Port;
        }
        const double Dish=.44*Land.Rise;
        const FVector Mast=Middle+Flank*(.4*Land.Wide)+Out*(.1*Land.Deep);
        const FVector Look=(Up*.8-Out*.75+Flank*.35).GetSafeNormal();
        Turn(Sheet,Mast,30.0,.95*Land.Rise,6,{{1.8,-.5},{1.0,.4},{.7,1.0}},Frame);
        Spin(Sheet,Mast+Up*(.95*Land.Rise),Look,Dish,Dish,Sides,{{.08,-.06},{.55,.1},{1.0,.4},{.97,.42},{.52,.15},{0.0,.06}},Shell,Shell);
        Spin(Sheet,Mast+Up*(.95*Land.Rise),Look,.03*Dish,.62*Dish,4,{{1.0,.08},{1.0,.96},{0.0,1.0}},Frame,Frame);
        const FVector Tower=Middle-Flank*(.32*Land.Wide)+Out*(.1*Land.Deep);
        Turn(Sheet,Tower,34.0,1.8*Land.Rise,6,{{1.6,-.3},{.7,.6},{.35,1.0}},Frame);
        Lantern(Lamps,Tower+Up*(1.8*Land.Rise),16.0);
        const int32 Wings=View.Detail>1 ? 6 : 3;
        for (int32 Wing=0;Wing<Wings;++Wing)
        {
            const FVector Post=Middle+Flank*(Land.Wide*(.16*Wing-.42))-Out*(.5*Land.Deep);
            Card(Sheet,Post,Flank,95.0,{{-.05,-2.4},{.05,-2.4},{.05,.3},{-.05,.3}},Frame);
            Card(Sheet,Post-Out*5.0,Flank,95.0,{{-1.05,.16},{.95,.16},{.8,1.04},{-1.2,1.04}},Shell);
            for (int32 Pane=0;Pane<3;++Pane)
                Card(Sheet,Post-Out*10.0,Flank,95.0,{{.64*Pane-.99,.22},{.64*Pane-.41,.22},{.64*Pane-.52,.98},{.64*Pane-1.1,.98}},Cell);
        }
    }

    // Banded gas giant with a split ring. Wide is its radius and Rise the height of its centre.
    static void Planet(FSheet& Sheet,const FLand& Land,const FView& View,double Angle)
    {
        constexpr int32 Bands=25;
        const int32 Sides=View.Detail>1 ? 52 : 32;
        const FVector Out(FMath::Cos(Angle),FMath::Sin(Angle),0.0);
        const FVector Flank(-Out.Y,Out.X,0.0);
        const FVector Hub=Spot(Land,Angle,0.0,0.0,Land.Rise);
        const FVector Axis=(FVector::UpVector+Flank*.45-Out*.2).GetSafeNormal();
        const FVector Right=FVector::CrossProduct(Axis,Out).GetSafeNormal();
        const FVector Fore=FVector::CrossProduct(Axis,Right);
        const int32 Start=Sheet.Points.Num();
        for (int32 Band=0;Band<Bands;++Band)
        {
            const double Pitch=UE_DOUBLE_PI*(static_cast<double>(Band)/(Bands-1)-.5);
            const double Belt=.5+.5*FMath::Sin(7.0*Pitch+2.2*Wave(2.3*Pitch,.7));
            const FLinearColor Cloud=Blend(FLinearColor(.34f,.2f,.42f),FLinearColor(.84f,.53f,.37f),Belt);
            const double Girth=Land.Wide*FMath::Cos(Pitch);
            Ring(Sheet,Hub+Axis*(Land.Wide*FMath::Sin(Pitch)),Right*Girth,Fore*Girth,Sides,0.0,0.0,Veil(View,Cloud,1,.35));
        }
        Sheet.Stitch(Start,Sides,Bands,true);
        const FLinearColor Dust=Veil(View,FLinearColor(.68f,.56f,.48f),1,.3);
        Spin(Sheet,Hub,Axis,Land.Wide,Land.Wide,Sides,{{1.3,-.004},{1.62,-.004},{1.62,.004},{1.3,.004}},Dust,Dust);
        Spin(Sheet,Hub,Axis,Land.Wide,Land.Wide,Sides,{{1.69,-.004},{1.96,-.004},{1.96,.004},{1.69,.004}},Dust*.7f,Dust*.7f);
    }

    // Long slab in the sea that carries oversized household things. Returns the middle of its top.
    static FVector Worktop(FSheet& Sheet,const FLand& Land,double Angle,const FLinearColor& Front,const FLinearColor& Top)
    {
        const FVector Up=FVector::UpVector;
        const FVector Out(FMath::Cos(Angle),FMath::Sin(Angle),0.0);
        const FVector Flank(-Out.Y,Out.X,0.0);
        const FVector Middle=Spot(Land,Angle,0.0,0.0,0.0);
        House(Sheet,Middle-Up*160.0,Flank*(1.05*Land.Wide),Out*Land.Deep,300.0,304.0,Front,Top);
        House(Sheet,Middle+Up*140.0,Flank*(1.08*Land.Wide),Out*(1.06*Land.Deep),46.0,50.0,Top*.9f,Top);
        return Middle+Up*187.0;
    }

    // Kettle, pot, storage jars, mug and spoon crock. Rise is the unit size of the things.
    static void Pantry(FSheet& Sheet,const FLand& Land,const FView& View,double Angle,const FRandomStream& Dice)
    {
        static const FLinearColor Enamels[]={FLinearColor(.58f,.12f,.09f),FLinearColor(.11f,.34f,.36f),FLinearColor(.74f,.5f,.16f)};
        static const FLinearColor Stores[]={FLinearColor(.58f,.27f,.11f),FLinearColor(.33f,.41f,.15f),FLinearColor(.7f,.56f,.33f)};
        const auto Tone=[&View,&Land](const FLinearColor& Shade) { return Veil(View,Shade,Land.Depth,.25); };
        const FVector Up=FVector::UpVector;
        const FVector Out(FMath::Cos(Angle),FMath::Sin(Angle),0.0);
        const FVector Flank(-Out.Y,Out.X,0.0);
        const FLinearColor Cream=Tone(FLinearColor(.82f,.76f,.64f));
        const FLinearColor Steel=Tone(FLinearColor(.48f,.51f,.55f));
        const FLinearColor Wood=Tone(FLinearColor(.46f,.27f,.14f));
        const FVector Board=Worktop(Sheet,Land,Angle,Tone(FLinearColor(.33f,.45f,.44f)),Tone(FLinearColor(.56f,.36f,.2f)));
        const int32 Sides=View.Detail>1 ? 18 : 11;
        const int32 First=Dice.RandHelper(5);
        for (int32 Slot=0;Slot<5;++Slot)
        {
            const int32 Kind=(Slot+First)%5;
            const double U=Land.Rise*Roll(Dice,.86,1.08);
            const FVector Foot=Board+Flank*(Land.Wide*(.4*Slot-.8))+Out*(Land.Deep*Roll(Dice,-.3,.3));
            const FLinearColor Glaze=Tone(Enamels[Dice.RandHelper(3)]);
            if (Kind==0)
            {
                const double Girth=.74*U;
                const double Tall=.9*U;
                Turn(Sheet,Foot,Girth,Tall,Sides,{{.84,0.0},{1.0,.08},{1.0,.38},{.8,.72},{.5,.88}},Glaze);
                Turn(Sheet,Foot,Girth,Tall,Sides,{{1.015,.18},{1.015,.27}},Cream);
                Turn(Sheet,Foot,Girth,Tall,Sides,{{.56,.85},{.5,.95},{.16,1.02},{.12,1.14},{0.0,1.16}},Cream);
                Spin(Sheet,Foot+Flank*(.8*Girth)+Up*(.38*Tall),(Flank*.8+Up*.7).GetSafeNormal(),.18*Girth,.78*Girth,8,{{1.3,0.0},{.8,.65},{1.0,1.0},{.7,.97}},Glaze,Glaze);
                Hoop(Sheet,Foot+Up*(.78*Tall),Flank*(.66*Girth),Up*(.7*Girth),.1,UE_DOUBLE_PI-.1,.07*Girth,Wood);
            }
            else if (Kind==1)
            {
                const double Girth=.86*U;
                const double Tall=.9*U;
                Turn(Sheet,Foot,Girth,Tall,Sides,{{.95,0.0},{1.0,.05},{1.0,1.0},{1.06,1.01},{1.06,1.06},{.98,1.07}},Steel);
                Turn(Sheet,Foot,Girth,Tall,Sides,{{1.0,1.06},{.7,1.22},{.14,1.3},{.14,1.42},{0.0,1.43}},Steel*1.12f);
                for (const double Side:{-1.0,1.0})
                    Hoop(Sheet,Foot+Flank*(.98*Side*Girth)+Up*(.76*Tall),Flank*(.26*Side*Girth),Up*(.14*Girth),-.5*UE_DOUBLE_PI,.5*UE_DOUBLE_PI,.045*Girth,Wood);
            }
            else if (Kind==2)
            {
                for (int32 Jar=0;Jar<2;++Jar)
                {
                    const double Girth=(Jar==0 ? .44 : .35)*U;
                    const double Tall=(Jar==0 ? 2.1 : 1.45)*U;
                    const FVector Base=Foot+Flank*((Jar==0 ? -.42 : .46)*U);
                    Turn(Sheet,Base,Girth,Tall,Sides,{{.95,0.0},{1.0,.04},{1.0,.8},{.84,.88}},Tone(Stores[Dice.RandHelper(3)]));
                    Turn(Sheet,Base,Girth,Tall,Sides,{{.92,.86},{.92,.98},{0.0,1.0}},Wood);
                    Card(Sheet,Base-Out*(1.03*Girth)+Up*(.34*Tall),Flank,.5*Girth,{{-1.0,0.0},{1.0,0.0},{1.0,1.1},{-1.0,1.1}},Cream);
                }
            }
            else if (Kind==3)
            {
                const double Girth=.6*U;
                const double Tall=1.05*U;
                Turn(Sheet,Foot,Girth,Tall,Sides,{{.9,0.0},{1.0,.05},{1.0,1.0},{.92,1.0},{.9,.84},{0.0,.83}},Glaze);
                Turn(Sheet,Foot,Girth,Tall,Sides,{{1.015,.66},{1.015,.8}},Cream);
                Hoop(Sheet,Foot+Flank*(.95*Girth)+Up*(.5*Tall),Flank*(.5*Girth),Up*(.34*Tall),-.5*UE_DOUBLE_PI,.5*UE_DOUBLE_PI,.09*Girth,Glaze);
            }
            else
            {
                Turn(Sheet,Foot,.48*U,.95*U,Sides,{{.86,0.0},{1.0,.1},{1.0,.9},{1.08,.94},{1.08,1.0},{.9,1.0},{.88,.8}},Cream);
                for (int32 Spoon=-1;Spoon<=1;++Spoon)
                {
                    const FVector Axis=(Up+Flank*(.24*Spoon)+Out*(.08*Spoon*Spoon)).GetSafeNormal();
                    Spin(Sheet,Foot+Up*(.55*U),Axis,.2*U,1.6*U,8,{{.22,0.0},{.2,.7},{.85,.82},{.95,.9},{.6,.98},{0.0,1.0}},Wood,Wood*1.15f);
                }
            }
        }
    }

    // Book tower, table lamp, armchair, potted palm and a row of volumes.
    static void Parlour(FSheet& Sheet,FSheet& Lamps,const FLand& Land,const FView& View,double Angle,const FRandomStream& Dice)
    {
        static const FLinearColor Covers[]={FLinearColor(.42f,.1f,.1f),FLinearColor(.1f,.24f,.3f),FLinearColor(.2f,.3f,.16f),FLinearColor(.5f,.31f,.12f),FLinearColor(.28f,.16f,.32f)};
        const auto Tone=[&View,&Land](const FLinearColor& Shade) { return Veil(View,Shade,Land.Depth,.25); };
        const FVector Up=FVector::UpVector;
        const FVector Out(FMath::Cos(Angle),FMath::Sin(Angle),0.0);
        const FVector Flank(-Out.Y,Out.X,0.0);
        const FLinearColor Paper=Tone(FLinearColor(.76f,.68f,.54f));
        const FLinearColor Gilt=Tone(FLinearColor(.72f,.5f,.18f));
        const FLinearColor Velvet=Tone(FLinearColor(.44f,.14f,.17f));
        const FVector Board=Worktop(Sheet,Land,Angle,Tone(FLinearColor(.26f,.14f,.09f)),Tone(FLinearColor(.42f,.24f,.14f)));
        const int32 Sides=View.Detail>1 ? 18 : 11;
        const int32 First=Dice.RandHelper(5);
        for (int32 Slot=0;Slot<5;++Slot)
        {
            const int32 Kind=(Slot+First)%5;
            const double U=Land.Rise*Roll(Dice,.88,1.08);
            const FVector Foot=Board+Flank*(Land.Wide*(.4*Slot-.8))+Out*(Land.Deep*Roll(Dice,-.2,.2));
            if (Kind==0)
            {
                double Level=0.0;
                for (int32 Volume=0;Volume<5;++Volume)
                {
                    const double Yaw=Roll(Dice,-.28,.28);
                    const double Thick=U*Roll(Dice,.2,.32);
                    const double Long=U*Roll(Dice,.66,.84);
                    const FVector Wide=Flank*FMath::Cos(Yaw)+Out*FMath::Sin(Yaw);
                    const FVector Deep=Out*FMath::Cos(Yaw)-Flank*FMath::Sin(Yaw);
                    const FVector Bed=Foot+Up*Level;
                    const FVector Edge=Bed-Deep*(.6*Long+6.0);
                    const FLinearColor Cover=Tone(Covers[Dice.RandHelper(5)]);
                    House(Sheet,Bed,Wide*Long,Deep*(.6*Long),Thick,Thick+2.0,Cover,Cover*1.1f);
                    if (Volume%2==0)
                    {
                        // Cut edge of the pages between two boards.
                        Card(Sheet,Edge+Up*(.14*Thick),Wide,1.0,{{-.95*Long,0.0},{.95*Long,0.0},{.95*Long,.72*Thick},{-.95*Long,.72*Thick}},Paper);
                    }
                    else
                    {
                        for (const double Band:{-.7,.7})
                            Card(Sheet,Edge+Wide*(Band*Long),Wide,1.0,{{-.04*Long,0.0},{.04*Long,0.0},{.04*Long,Thick},{-.04*Long,Thick}},Gilt);
                    }
                    Level+=Thick;
                }
            }
            else if (Kind==1)
            {
                Turn(Sheet,Foot,.42*U,2.2*U,Sides,{{1.0,0.0},{.9,.06},{.26,.12},{.14,.2},{.14,.62}},Gilt);
                Turn(Lamps,Foot,.74*U,2.2*U,Sides,{{0.0,.6},{1.0,.58},{.6,.94},{0.0,.95}},FLinearColor(1.f,.62f,.28f)*.4f);
                Turn(Sheet,Foot,.74*U,2.2*U,Sides,{{1.02,.57},{1.02,.595}},Gilt);
                Glimmer(Lamps,Foot-Out*(1.2*Land.Deep),.18*Land.Range,56.0,FLinearColor(1.f,.6f,.26f)*.4f,Dice);
            }
            else if (Kind==2)
            {
                House(Sheet,Foot,Flank*(.66*U),Out*(.6*U),.52*U,.53*U,Velvet,Velvet*1.15f);
                House(Sheet,Foot+Out*(.5*U),Flank*(.74*U),Out*(.2*U),1.3*U,1.48*U,Velvet,Velvet*1.15f);
                for (const double Side:{-1.0,1.0})
                {
                    House(Sheet,Foot+Flank*(.76*Side*U),Flank*(.16*U),Out*(.6*U),.64*U,.65*U,Velvet*.9f,Velvet);
                    Spin(Sheet,Foot+Flank*(.76*Side*U)+Out*(.6*U)+Up*(.68*U),-Out,.2*U,1.25*U,10,{{0.0,0.0},{1.0,0.0},{1.0,1.0},{0.0,1.0}},Velvet,Velvet*1.15f);
                }
                Blob(Sheet,Foot-Out*(.1*U)+Up*(.64*U),Out*(.42*U),Flank*(.48*U),Up*(.17*U),Sides,Gilt*.7f,Gilt);
            }
            else if (Kind==3)
            {
                Turn(Sheet,Foot,.42*U,.68*U,Sides,{{.7,0.0},{1.0,.88},{1.1,.9},{1.1,1.0},{.9,1.0},{.85,.9},{0.0,.88}},Tone(FLinearColor(.14f,.34f,.38f)));
                Palm(Sheet,Foot+Up*(.7*U),1.35*U,Roll(Dice,0.0,2.0*UE_DOUBLE_PI),Tone(FLinearColor(.3f,.2f,.12f)),Tone(FLinearColor(.12f,.28f,.1f)));
            }
            else
            {
                double Cursor=-.8*U;
                while (Cursor<.7*U)
                {
                    const double Half=U*Roll(Dice,.07,.12);
                    const double Tall=U*Roll(Dice,1.0,1.45);
                    const FVector Bed=Foot+Flank*(Cursor+Half);
                    House(Sheet,Bed,Flank*Half,Out*(.4*U),Tall,Tall+2.0,Tone(Covers[Dice.RandHelper(5)]),Paper);
                    Card(Sheet,Bed-Out*(.4*U+6.0)+Up*(.74*Tall),Flank,1.0,{{-Half,0.0},{Half,0.0},{Half,.06*Tall},{-Half,.06*Tall}},Gilt);
                    Cursor+=2.0*Half+3.0;
                }
            }
        }
    }

    // Bath duck afloat or on a rim. Nose is a level unit vector.
    static void Duck(FSheet& Sheet,const FView& View,int32 Depth,const FVector& Foot,const FVector& Nose,double Size)
    {
        const FVector Up=FVector::UpVector;
        const FVector Side=FVector::CrossProduct(Up,Nose);
        const FLinearColor Yolk=Veil(View,FLinearColor(.86f,.54f,.07f),Depth,.2);
        const FLinearColor Bill=Veil(View,FLinearColor(.8f,.22f,.04f),Depth,.2);
        const FLinearColor Ink=Veil(View,FLinearColor(.04f,.03f,.05f),Depth,.1);
        Blob(Sheet,Foot+Up*(.42*Size),Nose*Size,Side*(.74*Size),Up*(.62*Size),14,Yolk*.75f,Yolk);
        Blob(Sheet,Foot+Nose*(.55*Size)+Up*(1.28*Size),Nose*(.5*Size),Side*(.47*Size),Up*(.5*Size),12,Yolk*.85f,Yolk*1.05f);
        Blob(Sheet,Foot+Nose*(1.1*Size)+Up*(1.2*Size),Nose*(.24*Size),Side*(.24*Size),Up*(.09*Size),8,Bill*.8f,Bill);
        Spin(Sheet,Foot-Nose*(.7*Size)+Up*(.6*Size),(Up-Nose*.9).GetSafeNormal(),.28*Size,.6*Size,8,{{1.0,0.0},{.6,.6},{0.0,1.0}},Yolk,Yolk);
        for (const double Eye:{-1.0,1.0})
            Blob(Sheet,Foot+Nose*(.82*Size)+Side*(.34*Eye*Size)+Up*(1.42*Size),Nose*(.07*Size),Side*(.07*Size),Up*(.1*Size),6,Ink,Ink);
    }

    // Bottles, towel rolls, a duck and soap on a porcelain rim.
    static void Washroom(FSheet& Sheet,const FLand& Land,const FView& View,double Angle,const FRandomStream& Dice)
    {
        static const FLinearColor Dyes[]={FLinearColor(.14f,.44f,.5f),FLinearColor(.72f,.33f,.4f),FLinearColor(.47f,.37f,.66f),FLinearColor(.78f,.62f,.3f)};
        const auto Tone=[&View,&Land](const FLinearColor& Shade) { return Veil(View,Shade,Land.Depth,.25); };
        const FVector Up=FVector::UpVector;
        const FVector Out(FMath::Cos(Angle),FMath::Sin(Angle),0.0);
        const FVector Flank(-Out.Y,Out.X,0.0);
        const FLinearColor China=Tone(FLinearColor(.82f,.85f,.86f));
        const FVector Board=Worktop(Sheet,Land,Angle,Tone(FLinearColor(.56f,.68f,.73f)),China);
        const int32 Sides=View.Detail>1 ? 16 : 10;
        const int32 First=Dice.RandHelper(5);
        for (int32 Slot=0;Slot<5;++Slot)
        {
            const int32 Kind=(Slot+First)%5;
            const double U=Land.Rise*Roll(Dice,.86,1.08);
            const FVector Foot=Board+Flank*(Land.Wide*(.4*Slot-.8))+Out*(Land.Deep*Roll(Dice,-.3,.3));
            const FLinearColor Dye=Tone(Dyes[Dice.RandHelper(4)]);
            if (Kind==0 || Kind==3)
            {
                const double Girth=.42*U;
                const double Tall=(Kind==0 ? 2.0 : 1.5)*U;
                Turn(Sheet,Foot,Girth,Tall,Sides,{{.92,0.0},{1.0,.04},{1.0,.68},{.84,.78},{.34,.84},{.34,.9}},Dye);
                Turn(Sheet,Foot,Girth,Tall,Sides,{{.42,.88},{.42,1.02},{0.0,1.03}},China);
                Card(Sheet,Foot-Out*(1.04*Girth)+Up*(.2*Tall),Flank,.52*Girth,{{-1.0,.3},{-.7,0.0},{.7,0.0},{1.0,.3},{1.0,1.5},{.7,1.8},{-.7,1.8},{-1.0,1.5}},China);
                if (Kind==3)
                {
                    Turn(Sheet,Foot+Up*Tall,.06*U,.3*U,6,{{1.0,0.0},{1.0,1.0}},China);
                    Spin(Sheet,Foot+Up*(Tall+.3*U),Flank,.08*U,.42*U,6,{{0.0,-.3},{1.0,-.3},{1.0,.8},{.6,1.0},{0.0,1.0}},China,China);
                }
            }
            else if (Kind==1)
            {
                for (int32 Towel=0;Towel<3;++Towel)
                {
                    const double Along=Towel==2 ? 0.0 : .7*Towel-.35;
                    const double Tall=Towel==2 ? .91 : .33;
                    const FLinearColor Terry=Towel==1 ? China : Dye;
                    Spin(Sheet,Foot+Flank*(Along*U)+Up*(Tall*U)+Out*(.5*U),-Out,.34*U,U,Sides,{{0.0,0.0},{1.0,0.0},{1.0,.98},{.86,1.0},{.8,.95},{.5,.95},{.44,1.0},{0.0,1.0}},Terry,Terry*1.08f);
                }
            }
            else if (Kind==2)
            {
                Duck(Sheet,View,Land.Depth,Foot,Flank*(Slot%2==0 ? 1.0 : -1.0),.62*U);
            }
            else
            {
                Blob(Sheet,Foot+Up*(.24*U),Out*(.46*U),Flank*(.78*U),Up*(.28*U),Sides,Dye*.85f,Dye);
                for (int32 Bubble=0;Bubble<6;++Bubble)
                {
                    const double Along=U*(.26*Bubble-.65);
                    const double Size=U*Roll(Dice,.1,.2);
                    Blob(Sheet,Foot+Flank*Along-Out*(.36*U)+Up*(.7*Size),Out*Size,Flank*Size,Up*Size,8,China*.85f,China);
                }
            }
        }
    }

    // Foam mountain with a duck in front of it.
    static void Suds(FSheet& Sheet,const FLand& Land,const FView& View,double Angle,const FRandomStream& Dice)
    {
        const FVector Up=FVector::UpVector;
        const FVector Out(FMath::Cos(Angle),FMath::Sin(Angle),0.0);
        const FVector Flank(-Out.Y,Out.X,0.0);
        const FLinearColor Shade=Veil(View,FLinearColor(.55f,.68f,.82f),Land.Depth,.3);
        const int32 Wide=View.Detail>1 ? 14 : 8;
        const int32 Count=Wide+(View.Detail>1 ? 7 : 4);
        const int32 Sides=View.Detail>1 ? 12 : 9;
        for (int32 Index=0;Index<Count;++Index)
        {
            // A closed row at the waterline carries the smaller crest.
            const bool bCrest=Index>=Wide;
            const double Along=bCrest ? Roll(Dice,-.45,.45) : 2.0*(Index+.5)/Wide-1.0;
            const double Crown=1.0-.6*Along*Along;
            const double Size=Land.Rise*Crown*Roll(Dice,.3,.44)*(bCrest ? .8 : 1.0);
            const double Inset=Land.Deep*Roll(Dice,-.5,.5)*(bCrest ? .4 : 1.0);
            const double Tall=Land.Rise*Crown*(bCrest ? Roll(Dice,.34,.56) : Roll(Dice,0.0,.14));
            const FLinearColor Film=Blend(FLinearColor(.93f,.86f,.92f),FLinearColor(.84f,.94f,.96f),Dice.GetFraction());
            Blob(Sheet,Spot(Land,Angle,Along*Land.Wide,Inset,Tall),Out*Size,Flank*Size,Up*(.88*Size),Sides,Shade,Veil(View,Film,Land.Depth,.1));
        }
        const double Tack=Dice.GetFraction()<.5f ? -1.0 : 1.0;
        Duck(Sheet,View,Land.Depth,Spot(Land,Angle,.3*Tack*Land.Wide,-1.7*Land.Deep,0.0),Flank*Tack,.5*Land.Rise);
    }

    static void Raise(FSheet& Sheet,FSheet& Lamps,const FSite& Site,const FLand& Land,const FView& View,double Angle,const FRandomStream& Dice)
    {
        static constexpr int32 Finer[]={26,40,54,64};
        static constexpr int32 Deeper[]={9,13,16,19};
        const int32 Across=Finer[View.Detail];
        const int32 Rows=Deeper[View.Detail];
        const int32 Start=Sheet.Points.Num();
        const double Phase=Roll(Dice,3.0,90.0);
        int32 Summit=Start;
        for (int32 Row=0;Row<Rows;++Row)
            for (int32 Column=0;Column<Across;++Column)
            {
                const double X=2.0*Column/(Across-1)-1.0;
                const double Y=2.0*Row/(Rows-1)-1.0;
                const bool bRim=Row==0 || Column==0 || Row==Rows-1 || Column==Across-1;
                const double Z=bRim ? Keel-100.0 : Relief(Site,Land,X,Y,Phase);
                Sheet.Add(Spot(Land,Angle,X*Land.Wide,Y*Land.Deep,Z),Site.Rock);
                if (Z>Sheet.Points[Summit].Z) Summit=Sheet.Points.Num()-1;
            }
        const int32 Count=Sheet.Points.Num()-Start;
        const int32 Rim=Sheet.Corners.Num();
        Sheet.Stitch(Start,Across,Rows,false);
        Paint(Sheet,Start,Site,View,Land.Depth,Land.Rise);
        Surf(Sheet,Rim,Site,View,Land.Depth,Land.Range/11000.0);

        const FVector Top=Sheet.Points[Summit];
        const FVector Out(FMath::Cos(Angle),FMath::Sin(Angle),0.0);
        const FVector Flank(-Out.Y,Out.X,0.0);
        const auto Tone=[&View,&Land](float R,float G,float B) { return Veil(View,FLinearColor(R,G,B),Land.Depth,.3); };
        if (Land.Form==EForm::Beacon)
        {
            Turn(Sheet,Top,58.0,400.0,9,{{1.15,-.25},{.7,.74},{1.05,.76},{1.05,.8}},Tone(.78f,.74f,.66f));
            Turn(Lamps,Top,40.0,400.0,7,{{1.0,.8},{1.0,.93}},FLinearColor(1.f,.6f,.22f));
            Turn(Sheet,Top,58.0,400.0,9,{{.95,.93},{0.0,1.1}},Tone(.42f,.1f,.06f));
        }
        if (Land.Form==EForm::Mill) Windmill(Sheet,Land,View,Top,Out,Flank);
        if (Land.Form==EForm::Skyline) Quarter(Sheet,Lamps,Site,Land,View,Angle,Out,Flank,Dice);
        if (Land.Form==EForm::Outpost) Outpost(Sheet,Lamps,Land,View,Angle,Out,Flank,Dice);
        if (Land.Form==EForm::Cloister && View.Detail>1) Rose(Lamps,Top-Out*118.0+FVector(0.0,0.0,256.0),Flank,42.0);
        if (Land.Form==EForm::Castle || Land.Form==EForm::Cloister)
        {
            static const FTower Keep[]={{0.0,120.0,420.0,.5},{-210.0,80.0,300.0,.6},{190.0,95.0,340.0,.45},{330.0,60.0,210.0,.7}};
            static const FTower Minster[]={{0.0,105.0,500.0,1.0},{0.0,250.0,170.0,.4},{-170.0,85.0,270.0,.55},{175.0,85.0,300.0,.55},{320.0,60.0,130.0,.6}};
            const TArrayView<const FTower> Towers=Land.Form==EForm::Castle ? MakeArrayView(Keep) : MakeArrayView(Minster);
            for (const FTower& Tower:Towers)
            {
                const FVector Foot=Top+Flank*Tower.Along;
                Turn(Sheet,Foot,Tower.Girth,Tower.Tall,8,{{1.1,-450.0/Tower.Tall},{1.0,1.0}},Tone(.42f,.35f,.29f));
                Turn(Sheet,Foot,Tower.Girth,Tower.Tall,8,{{1.2,.98},{0.0,1.0+Tower.Roof}},Tone(.17f,.13f,.17f));
                Casement(Sheet,Lamps,Site,Land,View,Foot-Out*(1.08*Tower.Girth)+FVector(0.0,0.0,.6*Tower.Tall),Flank,16.0);
            }
        }
        if (Land.Form==EForm::Hamlet)
        {
            const FVector First=Spot(Land,Angle,Land.Lean*Land.Wide,-.5*Land.Deep,0.0);
            const int32 Homes=View.Detail>1 ? 18 : 10;
            TArray<FVector> Placed;
            for (int32 Try=0;Try<600 && Placed.Num()<Homes;++Try)
            {
                const int32 Index=Start+Dice.RandHelper(Count);
                const FVector Foot=Sheet.Points[Index];
                if (Foot.Z<40.0 || Foot.Z>FMath::Min(.62*Land.Rise+60.0,640.0) || Foot.Size2D()>Land.Range) continue;
                if (Sheet.Normals[Index].GetSafeNormal().Z<.5) continue;
                if (FVector::Dist2D(Foot,First)>1100.0) continue;
                if (Placed.ContainsByPredicate([&Foot](const FVector& Home) { return FVector::Dist2D(Foot,Home)<170.0; })) continue;
                Placed.Add(Foot);
                Cottage(Sheet,Lamps,Site,Land,View,Foot,Out,Flank,Roll(Dice,64.0,98.0),Dice);
            }
            if (View.Detail>0 && !Placed.IsEmpty())
            {
                FVector Crown=Placed[0];
                for (const FVector& Home:Placed) if (Home.Z>Crown.Z) Crown=Home;
                Turn(Sheet,Crown,48.0,430.0,4,{{1.0,-.3},{1.0,.6}},Tone(.6f,.54f,.45f));
                Turn(Sheet,Crown,48.0,430.0,4,{{1.25,.58},{.5,.8},{0.0,1.2}},Tone(.2f,.16f,.19f));
            }
            if (View.Detail>1 && (Site.Plan==1 || Site.Plan==2)) Quay(Sheet,Lamps,Site,Land,View,Angle,Out,Flank,Dice);
        }

        const double Timberline=Land.Rise*FMath::Min(Site.Cap,.75);
        const int32 Seedlings=View.Detail>2 ? 110 : 20*View.Detail;
        for (int32 Try=0;Try<Seedlings;++Try)
        {
            const int32 Index=Start+Dice.RandHelper(Count);
            const double Size=Roll(Dice,.1,.2)*FMath::Clamp(Land.Rise,500.0,1200.0);
            const bool bBare=Dice.GetFraction()>Site.Woods;
            const FVector Foot=Sheet.Points[Index];
            if (bBare || Foot.Z<60.0 || Foot.Z>Timberline || Sheet.Normals[Index].GetSafeNormal().Z<.6) continue;
            const FLinearColor Leaf=Veil(View,Site.Cover*.65f,Land.Depth,1.0-Foot.Z/Land.Rise);
            if (Site.bConifer && View.Detail>1) Fir(Sheet,Foot,Size,Leaf,Blend(Leaf,Veil(View,Site.Peak,Land.Depth,.4),Site.Peak.B>.8f ? .8 : .15));
            else if (Site.bConifer) Turn(Sheet,Foot,Size,Size,5,{{.3,-.1},{0.0,1.0}},Leaf);
            else Turn(Sheet,Foot,Size,Size,5,{{.2,-.1},{.46,.45},{0.0,.95}},Leaf);
        }

        // Everything below draws from the dice last, so all older details keep their places.
        if (View.Detail<1) return;
        if (Land.Depth<2 && (Site.Plan==0 || Site.Plan==7))
        {
            const FLinearColor Bark=Tone(.3f,.2f,.12f);
            const FLinearColor Leaf=Tone(.11f,.26f,.07f);
            for (int32 Try=0;Try<45*View.Detail;++Try)
            {
                const FVector Foot=Sheet.Points[Start+Dice.RandHelper(Count)];
                const double Size=Roll(Dice,.1,.17)*FMath::Clamp(Land.Rise,800.0,1400.0);
                const double Yaw=Roll(Dice,0.0,2.0*UE_DOUBLE_PI);
                if (Foot.Z<18.0 || Foot.Z>240.0 || Foot.Size2D()>Land.Range) continue;
                Palm(Sheet,Foot,Size,Yaw,Bark,Leaf);
            }
        }
        const bool bBrook=Site.Plan<5 || Site.Plan==7;
        if (bBrook && View.Detail>1 && Land.Depth==1 && Land.Form==EForm::Ridge) Cascade(Sheet,Site,Land,View,Start,Across,Rows,Dice);
        const bool bTown=Land.Form==EForm::Hamlet || Land.Form==EForm::Skyline || Land.Form==EForm::Castle || Land.Form==EForm::Cloister || Land.Form==EForm::Outpost;
        if (bTown && Site.bLamps)
            for (int32 Trail=-1;Trail<=1;++Trail)
                Glimmer(Lamps,Spot(Land,Angle,Land.Wide*(Land.Lean+.24*Trail),-.85*Land.Deep,0.0),.2*Land.Range,30.0*Land.Range/11000.0,FLinearColor(1.f,.58f,.2f)*.45f,Dice);
        if (Land.Form==EForm::Skyline && Site.Flip<0.0) Festoon(Lamps,Land,View,Angle,Dice);
    }

    static void Compose(FSheet* Sheets,const FSite& Site,const FView& World)
    {
        static const FLand Lands[]=
        {
            {0,2,EForm::Crater,52.0,18800.0,4600.0,2700.0,3900.0,0.0},
            {0,2,EForm::Ridge,-68.0,19200.0,5600.0,2300.0,2100.0,-.3},
            {0,2,EForm::Ridge,148.0,19400.0,5200.0,2300.0,1700.0,.35},
            {0,1,EForm::Ridge,24.0,13800.0,2300.0,1300.0,950.0,.4},
            {0,1,EForm::Ridge,-104.0,13600.0,2700.0,1500.0,1350.0,-.2},
            {0,0,EForm::Arch,-27.0,10800.0,620.0,0.0,900.0,0.0},
            {0,0,EForm::Stacks,-44.0,10600.0,900.0,300.0,1150.0,.3},
            {0,1,EForm::Stacks,83.0,13000.0,1000.0,330.0,1250.0,-.2},
            {0,1,EForm::Stacks,176.0,13500.0,1100.0,280.0,900.0,0.0},

            {1,2,EForm::Ridge,64.0,19000.0,6200.0,2400.0,2300.0,.25},
            {1,2,EForm::Ridge,-96.0,19300.0,5600.0,2300.0,1800.0,-.35},
            {1,2,EForm::Ridge,170.0,19400.0,4600.0,2200.0,1500.0,.2},
            {1,1,EForm::Hamlet,33.0,14200.0,2700.0,1500.0,900.0,.45},
            {1,1,EForm::Ridge,-58.0,13800.0,2300.0,1400.0,1100.0,-.3},
            {1,0,EForm::Beacon,-19.0,10400.0,780.0,600.0,330.0,0.0},
            {1,0,EForm::Stacks,112.0,10800.0,800.0,170.0,520.0,-.3},

            {2,2,EForm::Ridge,47.0,19200.0,6000.0,2500.0,2700.0,.3},
            {2,2,EForm::Ridge,-72.0,18900.0,5200.0,2500.0,2200.0,-.2},
            {2,2,EForm::Ridge,158.0,19400.0,5400.0,2300.0,1700.0,.1},
            {2,1,EForm::Castle,-34.0,13900.0,2200.0,1400.0,1150.0,.35},
            {2,1,EForm::Hamlet,88.0,14000.0,2800.0,1500.0,900.0,-.4},
            {2,0,EForm::Stacks,20.0,10700.0,900.0,190.0,300.0,.4},

            {3,2,EForm::Ridge,38.0,18900.0,5600.0,2700.0,4300.0,.2},
            {3,2,EForm::Ridge,-40.0,19100.0,5200.0,2700.0,3800.0,-.25},
            {3,2,EForm::Ridge,118.0,19300.0,5400.0,2400.0,2900.0,.3},
            {3,2,EForm::Ridge,-132.0,19300.0,5000.0,2400.0,2600.0,-.1},
            {3,1,EForm::Ridge,66.0,13900.0,2500.0,1500.0,1900.0,.3},
            {3,1,EForm::Hamlet,-74.0,14000.0,2400.0,1500.0,1700.0,-.35},
            {3,0,EForm::Stacks,14.0,10700.0,950.0,240.0,260.0,-.4},

            {4,2,EForm::Ridge,58.0,19200.0,6200.0,2300.0,1700.0,.3},
            {4,2,EForm::Ridge,-86.0,19000.0,5400.0,2300.0,2200.0,-.3},
            {4,2,EForm::Ridge,166.0,19400.0,4600.0,2200.0,1400.0,0.0},
            {4,1,EForm::Cloister,-24.0,13200.0,1250.0,1150.0,900.0,0.0},
            {4,1,EForm::Ridge,92.0,14200.0,2900.0,1400.0,800.0,.35},
            {4,0,EForm::Stacks,34.0,10500.0,800.0,150.0,680.0,.5},
            {4,0,EForm::Arch,-112.0,11200.0,560.0,0.0,780.0,0.0},

            {5,2,EForm::Ridge,56.0,19300.0,6400.0,2300.0,1300.0,.2},
            {5,2,EForm::Ridge,-78.0,19300.0,5600.0,2200.0,1050.0,-.3},
            {5,2,EForm::Ridge,172.0,19400.0,4800.0,2200.0,900.0,.1},
            {5,1,EForm::Hamlet,-30.0,14200.0,2300.0,1300.0,520.0,-.3},
            {5,1,EForm::Ridge,104.0,14200.0,2400.0,1300.0,600.0,.3},

            {6,2,EForm::Ridge,70.0,19300.0,5800.0,2300.0,1600.0,.3},
            {6,2,EForm::Ridge,-62.0,19300.0,5000.0,2300.0,1300.0,-.3},
            {6,2,EForm::Ridge,176.0,19400.0,4600.0,2200.0,1100.0,.2},
            {6,1,EForm::Hamlet,31.0,14300.0,2000.0,1300.0,560.0,.3},

            {5,1,EForm::Mill,21.0,13000.0,1150.0,850.0,360.0,.1},
            {6,1,EForm::Skyline,-21.0,13200.0,1600.0,900.0,520.0,.25},
            {6,1,EForm::Skyline,118.0,13900.0,2000.0,1000.0,440.0,-.3},

            // Fleet: Wide spreads the boats, Deep is the hull half length, positive Lean adds a tall ship.
            {0,0,EForm::Fleet,4.0,11600.0,800.0,140.0,560.0,1.0},
            {1,0,EForm::Fleet,25.0,11400.0,800.0,135.0,560.0,1.0},
            {1,1,EForm::Fleet,-46.0,11700.0,700.0,120.0,230.0,0.0},
            {2,0,EForm::Fleet,-10.0,11700.0,750.0,135.0,560.0,1.0},
            {2,1,EForm::Fleet,78.0,11500.0,700.0,125.0,230.0,0.0},
            {3,1,EForm::Fleet,-62.0,11700.0,600.0,115.0,220.0,0.0},
            {5,1,EForm::Fleet,-14.0,11600.0,650.0,110.0,210.0,0.0},
            {4,1,EForm::Viaduct,-11.0,13000.0,1300.0,210.0,420.0,.25},
            {6,1,EForm::Viaduct,5.0,13600.0,1900.0,230.0,520.0,-.22},

            // New rows go last, because the position in this table seeds the dice of every row.
            {7,2,EForm::Ridge,58.0,19200.0,6000.0,2300.0,1500.0,.25},
            {7,2,EForm::Ridge,-84.0,19300.0,5200.0,2200.0,1200.0,-.3},
            {7,2,EForm::Ridge,170.0,19400.0,4600.0,2200.0,1000.0,.1},
            {7,1,EForm::Crater,-42.0,14000.0,2300.0,1500.0,1150.0,0.0},
            {7,1,EForm::Ridge,96.0,14000.0,2500.0,1400.0,850.0,-.2},
            {7,0,EForm::Arch,-64.0,11000.0,600.0,0.0,800.0,0.0},
            {7,0,EForm::Reef,18.0,10900.0,1000.0,420.0,620.0,-.3},
            {7,1,EForm::Reef,-17.0,11900.0,800.0,360.0,520.0,.4},
            {7,1,EForm::Reef,134.0,11600.0,1100.0,420.0,560.0,.2},

            // Planet: Wide is the radius, Rise the height of the centre.
            {8,2,EForm::Planet,-66.0,22500.0,2300.0,0.0,4100.0,0.0},
            {8,2,EForm::Crater,48.0,19000.0,4800.0,2500.0,2300.0,0.0},
            {8,2,EForm::Ridge,-48.0,19200.0,5600.0,2300.0,1500.0,-.2},
            {8,2,EForm::Ridge,150.0,19400.0,5600.0,2300.0,1700.0,.25},
            {8,1,EForm::Crater,90.0,14000.0,2500.0,1500.0,900.0,0.0},
            {8,1,EForm::Ridge,-114.0,13900.0,2400.0,1400.0,1000.0,.2},
            {8,1,EForm::Outpost,20.0,13200.0,1500.0,800.0,440.0,.2},
            {8,0,EForm::Stacks,-18.0,10900.0,900.0,190.0,620.0,.4},

            // Household: Wide and Deep belong to the slab or foam bank, Rise is the size of the things.
            {9,1,EForm::Pantry,-28.0,13800.0,2200.0,520.0,500.0,0.0},
            {9,2,EForm::Pantry,52.0,18600.0,3600.0,700.0,820.0,0.0},
            {9,1,EForm::Pantry,118.0,14000.0,2200.0,520.0,460.0,0.0},
            {9,2,EForm::Pantry,-112.0,18800.0,3400.0,700.0,780.0,0.0},
            {10,1,EForm::Parlour,-30.0,13800.0,2300.0,560.0,520.0,0.0},
            {10,2,EForm::Parlour,48.0,18700.0,3600.0,760.0,840.0,0.0},
            {10,1,EForm::Parlour,112.0,14000.0,2300.0,560.0,480.0,0.0},
            {10,2,EForm::Parlour,-118.0,18800.0,3400.0,760.0,800.0,0.0},
            {11,1,EForm::Washroom,-34.0,13900.0,2200.0,520.0,500.0,0.0},
            {11,2,EForm::Washroom,56.0,18700.0,3500.0,700.0,800.0,0.0},
            {11,1,EForm::Washroom,126.0,14000.0,2200.0,520.0,460.0,0.0},
            {11,0,EForm::Suds,8.0,11000.0,900.0,300.0,420.0,0.0},
            {11,0,EForm::Suds,-78.0,11200.0,800.0,280.0,360.0,0.0},
            {11,1,EForm::Suds,84.0,12000.0,900.0,300.0,400.0,0.0}
        };
        int32 Order=0;
        for (const FLand& Land:Lands)
        {
            ++Order;
            if (Land.Plan!=Site.Plan) continue;
            if (World.Detail<1 && Land.Form>EForm::Skyline) continue;
            // Air warms towards the sun and cools away from it and with depth.
            const double Facing=.5+.5*FMath::Cos(FMath::DegreesToRadians(Land.Bearing));
            FView View=World;
            View.Air=World.Air*Blend(FLinearColor(.86f,.97f,1.1f),FLinearColor(1.1f,1.01f,.88f),FMath::Square(Facing)-.12*Land.Depth);
            const FRandomStream Dice(Site.Seed*1009+Order);
            const double Angle=View.Heading+Site.Flip*FMath::DegreesToRadians(Land.Bearing);
            FSheet& Sheet=Sheets[Land.Depth];
            if (Land.Form==EForm::Fleet) Moor(Sheet,Sheets[3],Site,Land,View,Angle,Dice);
            else if (Land.Form==EForm::Viaduct) Bridge(Sheet,Site,Land,View,Angle,Roll(Dice,3.0,90.0));
            else if (Land.Form==EForm::Arch) Span(Sheet,Site,Land,View,Angle,Roll(Dice,3.0,90.0));
            else if (Land.Form==EForm::Reef) Coral(Sheet,Site,Land,View,Angle,Dice);
            else if (Land.Form==EForm::Planet) Planet(Sheet,Land,View,Angle);
            else if (Land.Form==EForm::Pantry) Pantry(Sheet,Land,View,Angle,Dice);
            else if (Land.Form==EForm::Parlour) Parlour(Sheet,Sheets[3],Land,View,Angle,Dice);
            else if (Land.Form==EForm::Washroom) Washroom(Sheet,Land,View,Angle,Dice);
            else if (Land.Form==EForm::Suds) Suds(Sheet,Land,View,Angle,Dice);
            else if (Land.Form!=EForm::Stacks) Raise(Sheet,Sheets[3],Site,Land,View,Angle,Dice);
            else for (int32 Index=0;Index<(View.Detail>0 ? 7 : 4);++Index)
            {
                const bool bSkerry=Index>3;
                const double Along=Index==0 ? Land.Lean : Roll(Dice,-1.0,1.0);
                const double Out=Roll(Dice,-.5,.5);
                const double Share=bSkerry ? Roll(Dice,.06,.12) : 1.0/(1.0+.55*Index);
                const double Girth=bSkerry ? Roll(Dice,.5,.9) : FMath::Sqrt(Share);
                const double Phase=Roll(Dice,3.0,90.0);
                Needle(Sheet,Site,View,Spot(Land,Angle,Along*Land.Wide,Out*Land.Wide,0.0),Land.Deep*Girth,Land.Rise*Share,Phase,Land.Depth);
            }
        }
    }
}

#if WITH_DEV_AUTOMATION_TESTS
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawHinterlandTest,"Clawtillery.Visual.Hinterland",EAutomationTestFlags::EditorContext|EAutomationTestFlags::ClientContext|EAutomationTestFlags::ProductFilter)

bool FClawHinterlandTest::RunTest(const FString& Parameters)
{
    // The stage ends about 2400 units from its centre. Scenery keeps well away from it.
    constexpr double Clearance=8000.0;
    constexpr int32 FaceLimit=120000;
    const TCHAR* const Levels[]={TEXT("backyard"),TEXT("kitchen"),TEXT("rooftops"),TEXT("harbor"),TEXT("lounge"),TEXT("market"),TEXT("bath"),
        TEXT("aquarium"),TEXT("winter"),TEXT("orbit"),TEXT("pirates"),TEXT("tavern"),TEXT("abbey")};
    for (const TCHAR* Level:Levels)
    {
        const ClawHinterland::FSite* Site=ClawHinterland::Find(Level);
        if (!Site)
        {
            AddError(FString::Printf(TEXT("%s has no hinterland."),Level));
            continue;
        }
        for (int32 Detail=Site->Plan>ClawHinterland::LitePlans ? 1 : 0;Detail<4;++Detail)
        {
            ClawHinterland::FView View;
            View.Sunward=FVector(.6,.3,.74).GetSafeNormal();
            View.Heading=.46;
            View.Air=FLinearColor(.5f,.56f,.62f);
            View.Detail=Detail;
            ClawHinterland::FSheet Sheets[4];
            ClawHinterland::FSheet Again[4];
            ClawHinterland::Compose(Sheets,*Site,View);
            ClawHinterland::Compose(Again,*Site,View);
            bool bSame=true;
            bool bSound=true;
            int32 Faces=0;
            double Closest=1.e9;
            for (int32 Section=0;Section<4;++Section)
            {
                const ClawHinterland::FSheet& Sheet=Sheets[Section];
                if (Sheet.Points!=Again[Section].Points || Sheet.Paints!=Again[Section].Paints || Sheet.Corners!=Again[Section].Corners) bSame=false;
                if (Sheet.Points.Num()!=Sheet.Normals.Num() || Sheet.Points.Num()!=Sheet.Paints.Num() || Sheet.Corners.Num()%3!=0) bSound=false;
                for (const FVector& Point:Sheet.Points) if (Point.ContainsNaN()) bSound=false;
                for (const FVector& Normal:Sheet.Normals) if (Normal.ContainsNaN()) bSound=false;
                for (const int32 Corner:Sheet.Corners)
                {
                    if (Sheet.Points.IsValidIndex(Corner)) Closest=FMath::Min(Closest,Sheet.Points[Corner].Size2D());
                    else bSound=false;
                }
                Faces+=Sheet.Corners.Num()/3;
            }
            const FString Label=FString::Printf(TEXT("%s, detail %d, %d faces, nearest %.0f: "),Level,Detail,Faces,Closest);
            TestTrue(Label+TEXT("deterministic"),bSame);
            TestTrue(Label+TEXT("valid buffers"),bSound);
            TestTrue(Label+TEXT("clear of the stage"),Closest>Clearance);
            TestTrue(Label+TEXT("within the face budget"),Faces>0 && Faces<FaceLimit);
        }
    }
    return true;
}
#endif

void AClawStage::ClearHinterland()
{
    if (Hinterland)
    {
        Hinterland->ClearAllMeshSections();
        Hinterland->SetVisibility(false);
    }
    HinterlandSite.Reset();
    HinterlandGrade=INDEX_NONE;
}

void AClawStage::TendHinterland(int32 Detail)
{
    if (HinterlandSite!=Venue && !HinterlandSite.IsEmpty()) ClearHinterland();
    const ClawHinterland::FSite* Scheme=ClawHinterland::Find(Venue);
    if (!Scheme) return;
    if (Detail<1 && Scheme->Plan>ClawHinterland::LitePlans)
    {
        // These venues had no hinterland before, so low quality keeps its former cost.
        if (!HinterlandSite.IsEmpty()) ClearHinterland();
        return;
    }
    const UProceduralMeshComponent* Basin=nullptr;
    for (const auto& Pair:Parts)
    {
        const UProceduralMeshComponent* Model=Pair.Value.Model;
        if (!Model || !(Pair.Value.Flags&1) || !Model->IsVisible()) continue;
        if (!Basin || Model->Bounds.BoxExtent.X>Basin->Bounds.BoxExtent.X) Basin=Model;
    }
    if (!Basin) return;
    const FVector Middle=Basin->Bounds.Origin;
    const FVector Extent=Basin->Bounds.BoxExtent;
    const double Fit=FMath::Min(FMath::Min(Extent.X,Extent.Y)/ClawHinterland::SeaSpan,1.1);
    if (Fit<.7) return;
    const FVector2D Hub(Middle.X,Middle.Y);
    const bool bSameSite=Hinterland && HinterlandSite==Venue;
    const bool bBuilt=bSameSite && HinterlandGrade==Detail;
    if (bBuilt && Hub.Equals(HinterlandHub,40.0)) return;
    if (!Hinterland)
    {
        Hinterland=MakeMesh();
        Hinterland->SetCastShadow(false);
        Hinterland->SetVisibleInRayTracing(false);
    }
    const double Level=bSameSite ? Hinterland->GetComponentLocation().Z : Middle.Z+Extent.Z;
    HinterlandHub=Hub;
    Hinterland->SetWorldScale3D(FVector(Fit));
    Hinterland->SetWorldLocation(FVector(Hub.X,Hub.Y,Level));
    if (bBuilt) return;

    HinterlandSite=Venue;
    HinterlandGrade=Detail;
    const float Peak=FMath::Max3(Mist.R,Mist.G,Mist.B);
    const float Gloom=1.f-FMath::Clamp(Peak*1.8f,0.f,1.f);
    ClawHinterland::FView View;
    View.Sunward=-Sun->GetForwardVector();
    View.Heading=FMath::Atan2(View.Sunward.Y,View.Sunward.X);
    View.Air=Peak>.001f ? Mist*(FMath::Clamp(Peak,.14f,.7f)/Peak) : FLinearColor(.14f,.16f,.2f);
    View.Detail=FMath::Clamp(Detail,0,3);
    ClawHinterland::FSheet Sheets[4];
    ClawHinterland::Compose(Sheets,*Scheme,View);

    Hinterland->ClearAllMeshSections();
    static constexpr float Shine[]={.05f,.15f,.28f,1.6f};
    for (int32 Section=0;Section<4;++Section)
    {
        ClawHinterland::FSheet& Sheet=Sheets[Section];
        if (Sheet.Corners.IsEmpty()) continue;
        for (FVector& Normal:Sheet.Normals) Normal=Normal.GetSafeNormal(UE_SMALL_NUMBER,FVector::UpVector);
        Hinterland->CreateMeshSection(Section,Sheet.Points,Sheet.Corners,Sheet.Normals,TArray<FVector2D>(),Sheet.Paints,TArray<FProcMeshTangent>(),false);
        UMaterialInstanceDynamic* Look=UMaterialInstanceDynamic::Create(Solid.Get(),Hinterland.Get());
        if (!Look) continue;
        Look->SetVectorParameterValue(TEXT("Tint"),FLinearColor::White);
        Look->SetScalarParameterValue(TEXT("Glow"),Shine[Section]*(1.f+(Section==3 ? 1.8f : .7f)*Gloom));
        Hinterland->SetMaterial(Section,Look);
    }
    Hinterland->SetVisibility(true);
}
