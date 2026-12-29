// Short fur for the closest cats. Fibres are sampled from the triangles that are
// already on screen, so they inherit the pigment, scars and pose of every rig.
#include "ClawStage.h"
#include "Camera/CameraActor.h"
#include "Containers/ArrayView.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Misc/AutomationTest.h"
#include "ProceduralMeshComponent.h"

// The one coat in progress. It grows in slices, so no frame pays for a whole head.
struct FClawComb
{
    TArray<FVector> P,N;
    TArray<FColor> C;
    TArray<FVector2D> UV;
    TArray<FProcMeshTangent> T;
    TArray<int32> I;
    FVector Axis=FVector::UpVector;
    // Reach is the length of an ear from its joint to the tip.
    double Rate=0.,Girth=0.,Reach=1.;
    uint32 Owner=0,Stamp=0;
    // Tier 0 means idle. Next is the first skin vertex that is still to be combed.
    int32 Tier=0,Rungs=2,Next=0,Breed=0;
};

namespace ClawFur
{
    // Region codes from coatFlags() in runtime/Scene.cjs. Zero is a short haired torso.
    constexpr uint32 HeadShort=1,EarRegion=2,LegRegion=3,TailRegion=4,Jacketed=5,BodyLong=6,HeadLong=7;

    struct FGrowth
    {
        FVector Flow=FVector::ZeroVector;
        double Length=0.;
        double Lift=0.;
        double Stray=1.;
        double Fluff=0.;
        // One is smooth velvet, zero falls in free locks.
        double Calm=0.;
    };

    // What a breed changes about the coat of the house cat in row 0. Length, Lift and Rate are
    // factors, Calm is the least smoothness. Ruff scales the cheek collar and Fan turns it outwards.
    // Plume is the length of the tail coat and Bush its lift, Tuft the brush on the ear tips.
    struct FCoat { double Length,Lift,Calm,Rate,Ruff,Fan,Plume,Bush,Tuft; };
    // Same order as SHAPES in runtime/Acting.cjs. A coat without Rate stays bare.
    constexpr FCoat Coats[]={
        {1.,1.,0.,1.,1.,0.,1.,.44,0.},          // 0 house cat
        {1.2,1.08,0.,1.08,1.65,.1,1.5,.52,1.},  // 1 Maine Coon: lynx tips, long collar, plume
        {.5,.62,.85,.95,.25,0.,.42,.2,0.},      // 2 Siamese: sleek and close
        {1.3,1.28,0.,1.15,1.45,.55,1.5,.66,.2}, // 3 Persian: powder puff
        {.62,.66,.7,.95,.45,0.,.6,.27,0.},      // 4 Bengal: glossy pelt
        {.9,1.05,.25,1.,.7,.12,1.3,.85,0.},     // 5 Japanese Bobtail: pompom
        {.78,1.7,.6,1.2,1.1,.42,.9,.52,0.},     // 6 British Shorthair: upright plush
        {0.,0.,1.,0.,0.,0.,0.,0.,0.}};          // 7 Sphynx: bare skin
    // Shorter coats do not show from afar and leave their distant slots to the long ones.
    constexpr double Sleek=.7;

    // Acting.cjs closes every shaped skin with a triangle without area. Its pigment names the breed.
    static int32 ReadBreed(const TArray<FProcMeshVertex>& V)
    {
        constexpr int32 Crest=67,Seal=23,Pitch=8;
        const int32 Last=V.Num()-1;
        if (Last<5) return 0;
        const FProcMeshVertex& Mark=V[Last];
        if (FMath::Abs(static_cast<int32>(Mark.Color.R)-Crest)>1 || FMath::Abs(static_cast<int32>(Mark.Color.G)-Seal)>1) return 0;
        if (V[Last-1].Position!=Mark.Position || V[Last-2].Position!=Mark.Position) return 0;
        const int32 Row=(static_cast<int32>(Mark.Color.B)+Pitch/2)/Pitch;
        return Row<static_cast<int32>(UE_ARRAY_COUNT(Coats)) ? Row : 0;
    }

    // Small deterministic generator. The state must never be zero.
    static double Roll(uint32& State)
    {
        State^=State<<13; State^=State>>17; State^=State<<5;
        return static_cast<double>(State>>8)/16777216.;
    }

    static double Ease(double Low,double High,double Value)
    {
        const double Mix=FMath::Clamp((Value-Low)/(High-Low),0.,1.);
        return Mix*Mix*(3.-2.*Mix);
    }

    // Vertex pigment is squared by the material, so these steps stay small.
    static uint8 Dip(double Pigment,double Light,double Tip)
    {
        const double Lit=Pigment*Light;
        return static_cast<uint8>(FMath::Clamp(Lit+(255.-Lit)*.05*Tip,0.,255.));
    }

    // Distance from the eye in socket radii. Both sockets are turned outwards by
    // 1.064 radians, see eyeSocket in art.js.
    static double Socket(const FVector& P)
    {
        const double X=.5*P.X-8.84,Flank=.5*FMath::Abs(P.Y)-4.14,H=.5*P.Z-6.19;
        if (.875*X+.485*Flank<=-4.) return 9.;
        return FMath::Sqrt(FMath::Square((.485*X-.875*Flank)/3.2)+FMath::Square(H/3.1));
    }

    // Velvet hides less skin per fibre than long locks, so the face gets a larger share. From afar
    // only the outline counts, and the share moves to the collar. Even there it stays below the
    // share of the next tier, see the note on subsets in Step().
    static double Nap(uint32 Region,const FVector& Centre,int32 Tier)
    {
        if (Region!=HeadShort && Region!=HeadLong) return 1.;
        const double Face=Ease(2.,7.,.5*Centre.X);
        return Tier==1 ? FMath::Lerp(1.15,.6,Face) : FMath::Lerp(.82,1.4,Face);
    }

    // Guides sit in jittered cells. The nearest one gives each lock an organic outline.
    struct FLock
    {
        FVector Heart=FVector::ZeroVector;
        uint32 Seed=1;
    };

    static FLock Gather(const FVector& Root,double Cell)
    {
        const int32 Gx=FMath::FloorToInt32(Root.X/Cell-.5);
        const int32 Gy=FMath::FloorToInt32(Root.Y/Cell-.5);
        const int32 Gz=FMath::FloorToInt32(Root.Z/Cell-.5);
        FLock Best;
        double Least=UE_BIG_NUMBER;
        for (int32 K=0;K<8;++K)
        {
            const int32 Cx=Gx+(K&1),Cy=Gy+((K>>1)&1),Cz=Gz+(K>>2);
            uint32 Hash=(static_cast<uint32>(Cx)*73856093u)^(static_cast<uint32>(Cy)*19349663u)^(static_cast<uint32>(Cz)*83492791u);
            Hash=(Hash^(Hash>>13))*1597334677u;
            Hash^=Hash>>16;
            const FVector Heart=FVector(Cx+.25+(Hash&255u)/510.,Cy+.25+((Hash>>8)&255u)/510.,Cz+.25+((Hash>>16)&255u)/510.)*Cell;
            const double Gap=FVector::DistSquared(Heart,Root);
            if (Gap<Least)
            {
                Least=Gap;
                Best.Heart=Heart;
                Best.Seed=FMath::Max(Hash,1u);
            }
        }
        return Best;
    }

    // Combing map. Model space is twice the size of art.js: X forward, Y sideways, Z up.
    // The limits below are in the original units. Returns false where skin stays bare.
    // Share runs from the joint of an ear to its tip. The coat of row 0 changes nothing.
    static bool Grow(uint32 Region,const FCoat& Coat,double Share,const FVector& P,const FVector& Up,const FVector& Axis,FGrowth& Out)
    {
        // Long haired breeds also feather their legs and carry a longer bib.
        const double Shaggy=FMath::Max(0.,Coat.Ruff-1.);
        const double X=.5*P.X,Flank=.5*FMath::Abs(P.Y),H=.5*P.Z;
        if (Region==HeadShort || Region==HeadLong)
        {
            const double Orbit=Socket(P);
            const double Nose=FMath::Square((X-10.8)/1.6)+FMath::Square((H-4.7)/1.2)+FMath::Square(Flank/1.8);
            const double Gape=FVector(FMath::Max(8.6-X,0.),FMath::Max(Flank-2.6,0.),FMath::Max3(.6-H,H-4.7,0.)).Size();
            if (Orbit<1. || Nose<1. || Gape<=0.) return false;
            const double Muzzle=Ease(6.5,9.5,X)*(1.-Ease(5.,7.,H));
            const double Face=Ease(3.,9.,X);
            const double Velvet=Ease(1.5,5.5,X)*Ease(6.4,8.4,H);
            const double Ruff=Ease(4.1,6.2,Flank)*(1.-Ease(5.,7.5,H))*(1.-Ease(4.8,7.6,X));
            const double Clear=Ease(1.,1.8,Orbit);
            const double Lip=Ease(0.,1.5,Gape);
            const double Crown=Ease(8.5,11.,H);
            const double Throat=(1.-Ease(-.5,2.5,H))*(1.-Ease(4.,7.5,X));
            Out.Length=FMath::Lerp(FMath::Lerp(FMath::Lerp(2.3,1.3,Face),.85,Velvet),.72,Muzzle)*Coat.Length+(Region==HeadLong ? 2. : 1.5)*Ruff*Coat.Ruff;
            if (Region==HeadLong)
            {
                Out.Length*=1.+.45*(1.-Face);
                Out.Fluff=Ruff;
            }
            Out.Length*=FMath::Min(.42+.58*Clear,.5+.5*Lip)*(1.-.3*Throat);
            Out.Calm=FMath::Max(Coat.Calm,FMath::Max3(Muzzle,Velvet,FMath::Max(.55*Face,1.-FMath::Min(Clear,Lip))));
            Out.Lift=(FMath::Lerp(.32,.17,FMath::Max(Muzzle,Velvet))+.14*Ruff)*(1.-.25*Crown)*(1.-.4*Throat)*(.65+.35*Clear);
            Out.Lift=FMath::Min(.7,Out.Lift*Coat.Lift);
            Out.Stray=FMath::Min(1.-Out.Calm,(1.-Crown)*(1.-Throat));
            // Hair fans out from the nose, sinks along the jaw and parts around the eyes.
            Out.Flow=(P-FVector(21.6,0.,9.6)).GetSafeNormal();
            Out.Flow.Z-=.06*Flank;
            // The cheek ruffs sweep back and down behind the whisker pads. Round faces fan them out.
            Out.Flow+=FVector(-.3,P.Y<0. ? -Coat.Fan : Coat.Fan,-.42-.2*Out.Fluff)*Ruff;
            const FVector Away=(P-FVector(17.56,P.Y<0. ? -8.28 : 8.28,12.38)).GetSafeNormal();
            Out.Flow+=Away*(1.4*(1.-Clear));
            return true;
        }
        if (Region==EarRegion)
        {
            // The pink cup faces forwards and stays clean.
            if (Up.X>.3) return false;
            const double Rim=Ease(-.1,.3,Up.X);
            // Lynx tips: loose hairs run on past the end of the ear and close to a brush.
            const double Brush=Coat.Tuft*Ease(.62,.95,Share);
            Out.Flow=Axis; Out.Length=.85*(1.-.45*Rim)*Coat.Length+4.2*Brush; Out.Lift=.24*(1.-.6*Brush);
            Out.Stray=1.-Rim; Out.Calm=.6*(1.-Brush);
            return true;
        }
        if (Region==LegRegion)
        {
            // No fur on the pads below the paw.
            if (H<-6.4 && Up.Z<-.35) return false;
            const double Shin=Ease(-6.,-1.,H);
            Out.Flow=FVector(FMath::Lerp(.8,-.2,Shin),0.,-1.);
            Out.Length=FMath::Lerp(.65,1.35,Shin)*Coat.Length+1.8*Shaggy*Shin*Ease(.1,.7,-Up.X);
            Out.Lift=.27*Coat.Lift; Out.Stray=Shin; Out.Calm=FMath::Max(Coat.Calm,.75-.5*Shin);
            return true;
        }
        if (Region==TailRegion)
        {
            Out.Flow=Axis; Out.Length=2.4*Coat.Plume; Out.Lift=Coat.Bush; Out.Calm=Coat.Calm;
            return true;
        }
        // A jacket covers the back and flanks. Leave only the chest, rump and belly.
        if (Region==Jacketed && X>-9. && X<6.2 && H>-5.2) return false;
        Out.Flow=FVector(-1.,0.,-.5);
        const double Belly=1.-Ease(-5.,-2.,H);
        Out.Length=(1.9+.5*Belly)*Coat.Length;
        Out.Calm=Coat.Calm;
        if (Region==BodyLong)
        {
            const double Bib=Ease(4.,7.5,X)*(1.-Ease(-.5,2.,H));
            Out.Fluff=FMath::Max(Bib,Belly);
            Out.Length*=1.5+.25*Out.Fluff+.4*Shaggy*Bib;
        }
        // Lie flat below the kerchief and the scarf.
        const double Cover=Ease(-9.,-6.5,X)*Ease(0.,2.,H);
        Out.Lift=FMath::Lerp(.36*Coat.Lift,.18,Cover);
        Out.Stray=1.-Cover;
        if (Region==Jacketed)
        {
            const double Hem=FMath::Max3(Ease(6.2,8.,X),Ease(9.,10.,-X),1.-Ease(-6.4,-5.2,H));
            Out.Length*=.4+.6*Hem;
            Out.Lift*=.6+.4*Hem;
            Out.Stray*=Hem;
        }
        return true;
    }

    // Tiers 1 to 3: distant cats, follow camera, portrait.
    struct FRecipe { double Rate,Girth,Limit; int32 Rungs; };
    constexpr FRecipe Recipes[3]={{1.2,.26,4000.,1},{1.9,.15,7000.,2},{5.,.085,20000.,3}};

    // Measures the skin and prepares a coat of tapered, curved ribbons for Step().
    static void Begin(FClawComb& Job,const TArray<FProcMeshVertex>& V,double Density)
    {
        // Tails and ears start at their joint, so the centroid points to the tip.
        double Area=0.;
        FVector Axis=FVector::ZeroVector;
        for (int32 J=0;J+2<V.Num();J+=3)
        {
            const double Double=FVector::CrossProduct(V[J+1].Position-V[J].Position,V[J+2].Position-V[J].Position).Size();
            Area+=.5*Double*Nap(Job.Stamp&7u,(V[J].Position+V[J+1].Position+V[J+2].Position)/3.,Job.Tier);
            Axis+=(V[J].Position+V[J+1].Position+V[J+2].Position)*Double;
        }
        Axis=Axis.GetSafeNormal(UE_SMALL_NUMBER,FVector::UpVector);
        Job.Breed=ReadBreed(V);
        Job.Reach=1.;
        if ((Job.Stamp&7u)==EarRegion)
            for (const FProcMeshVertex& Point:V) Job.Reach=FMath::Max(Job.Reach,Point.Position|Axis);
        const FRecipe& Recipe=Recipes[Job.Tier-1];
        Job.Axis=Axis;
        Job.Rate=FMath::Min(Recipe.Rate*Density*Coats[Job.Breed].Rate,Recipe.Limit/FMath::Max(Area,1.));
        Job.Girth=Recipe.Girth/FMath::Sqrt(FMath::Max(Density,.1));
        Job.Rungs=Recipe.Rungs;
        Job.Next=0;
        const int32 Guess=static_cast<int32>(Area*Job.Rate)+64;
        const int32 Each=2*Job.Rungs+1;
        // Reset keeps the memory, which is bounded by the largest single coat.
        Job.P.Reset(Guess*Each);Job.N.Reset(Guess*Each);Job.C.Reset(Guess*Each);Job.UV.Reset(Guess*Each);Job.T.Reset(Guess*Each);
        Job.I.Reset(Guess*(6*Job.Rungs-3));
    }

    // Combs on from Job.Next until the budget or the skin runs out. Returns the fibres spent.
    static int32 Step(FClawComb& Job,const TArray<FProcMeshVertex>& V,uint32 Region,int32 Budget)
    {
        constexpr double Cell=2.3;
        const bool bHead=Region==HeadShort || Region==HeadLong;
        const FVector Axis=Job.Axis;
        const FCoat& Coat=Coats[Job.Breed];
        const double Rate=Job.Rate,Girth=Job.Girth;
        const int32 Rungs=Job.Rungs;
        TArray<FVector>& P=Job.P;
        TArray<FVector>& N=Job.N;
        TArray<FColor>& C=Job.C;
        TArray<FVector2D>& UV=Job.UV;
        TArray<FProcMeshTangent>& T=Job.T;
        TArray<int32>& I=Job.I;
        int32 Spent=0;
        for (int32& J=Job.Next;J+2<V.Num() && Spent<Budget;J+=3)
        {
            const FProcMeshVertex& A=V[J];
            const FProcMeshVertex& B=V[J+1];
            const FProcMeshVertex& D=V[J+2];
            const double Twice=FVector::CrossProduct(B.Position-A.Position,D.Position-A.Position).Size();
            const double Edge=FMath::Sqrt(FMath::Max3(FVector::DistSquared(A.Position,B.Position),
                FVector::DistSquared(B.Position,D.Position),FVector::DistSquared(D.Position,A.Position)));
            // Brow whiskers, toe creases and the earring are slivers. Do not grow hair on them.
            if (Twice<=.26*Edge) continue;
            uint32 Seed=(static_cast<uint32>(J)+17u)*2654435761u;
            Seed=FMath::Max(Seed^(Seed>>15),1u);
            const double Dense=Rate*Nap(Region,(A.Position+B.Position+D.Position)/3.,Job.Tier);
            const int32 Count=static_cast<int32>(.5*Twice*Dense+Roll(Seed));
            Spent+=Count;
            for (int32 K=0;K<Count;++K)
            {
                // Spend the same rolls on every fibre. A coarse coat is then a subset
                // of the fine one and a change of tier does not reshuffle the fur.
                double U=Roll(Seed),W=Roll(Seed);
                const double Vary=Roll(Seed),Turn=Roll(Seed)-.5,Twist=Roll(Seed)-.5,Wild=Roll(Seed);
                if (U+W>1.) {U=1.-U;W=1.-W;}
                const double O=1.-U-W;
                const FVector Root=A.Position*O+B.Position*U+D.Position*W;
                const FVector Up=(A.Normal*O+B.Normal*U+D.Normal*W).GetSafeNormal(UE_SMALL_NUMBER,FVector::UpVector);
                FGrowth Growth;
                if (!Grow(Region,Coat,(Root|Axis)/Job.Reach,Root,Up,Axis,Growth)) continue;
                FVector Lay=Growth.Flow-Up*(Growth.Flow|Up);
                if (!Lay.Normalize(.01))
                {
                    Lay=FVector::CrossProduct(Up,FVector(Up.Y,Up.Z,Up.X));
                    if (!Lay.Normalize()) continue;
                }
                // The nearest guide owns this fibre. A lock shares its sweep, length, bend and tone.
                const FLock Lock=Gather(Root,Cell);
                uint32 Tuft=Lock.Seed;
                const double Shade=Roll(Tuft),Reach=Roll(Tuft),Lean=Roll(Tuft)-.5,Bow=Roll(Tuft)-.5;
                const double Free=1.-Growth.Calm;
                // Broad waves turn whole patches, guides part the locks, single hairs barely differ.
                const double Swirl=(.3+.7*Free)*(.2*FMath::Sin(.23*Root.X+.31*Root.Z)+.16*FMath::Sin(.37*Root.Y-.19*Root.X+1.7)+.14*Turn)+.5*Free*Lean;
                const FVector Cross=FVector::CrossProduct(Up,Lay);
                Lay=Lay*FMath::Cos(Swirl)+Cross*FMath::Sin(Swirl);
                const FVector Side=FVector::CrossProduct(Up,Lay);
                FVector Pull=Lock.Heart-Root;
                const double Across=(Pull|Side)/Cell,Ahead=(Pull|Lay)/Cell;
                // Outer hairs end early, which tapers each lock to a soft point.
                const double Fringe=Free*FMath::Min(1.,2.2*(Across*Across+Ahead*Ahead));
                const double Loose=Wild>.98 ? Growth.Stray : 0.;
                double Long=Growth.Length*(.86+.28*Vary)*(1.+Free*(.5*Reach-.22))*(1.-.3*Fringe)*(1.+.25*Loose);
                // Cut back any tip that would hang into an eye socket.
                if (bHead) Long*=FMath::Lerp(.35,1.,Ease(1.,1.1,Socket(Root+Lay*Long)));
                const double High=Long*Growth.Lift*(.88+.24*Wild)*(1.+.3*Loose);
                // Tips gather mostly sideways, bend with their guide and sag a little.
                Pull=(Side*(.8*Across)+Lay*(.3*Ahead))*(Cell*(.35+.65*Free));
                Pull=Pull.GetClampedToMaxSize(.36*Long)+Side*(.24*Free*Bow*Long)+(Up*Up.Z-FVector::UpVector)*(.12*Free*Long);
                // Roll the ribbons individually so some always face a grazing camera.
                const FVector Span=Side*FMath::Cos(2.*Twist)+Up*FMath::Sin(2.*Twist);
                const double Wide=Girth*FMath::Clamp(.6+.25*Long,.7,1.15);
                // Locks read as soft volumes: pale in the middle, deeper at the partings.
                const double Tone=(1.+Free*(.12*Shade-.06))*(.98+.04*Vary)*(1.02-.08*Fringe);
                const FVector Dye(O*A.Color.R+U*B.Color.R+W*D.Color.R,
                    O*A.Color.G+U*B.Color.G+W*D.Color.G,O*A.Color.B+U*B.Color.B+W*D.Color.B);
                const int32 First=P.Num();
                for (int32 Rung=0;Rung<=Rungs;++Rung)
                {
                    const bool bTip=Rung==Rungs;
                    const double S=static_cast<double>(Rung)/Rungs;
                    const FVector Point=Root+Lay*(Long*S*(.7+.3*S))+Up*(High*S*(1.6-.6*S)-.06)+Pull*(S*S);
                    const FVector Along=(Lay*(Long*(.7+.6*S))+Up*(High*(1.6-1.2*S))+Pull*(2.*S)).GetSafeNormal(UE_SMALL_NUMBER,Lay);
                    const double Half=Wide*(.95+1.6*S)*(1.-S);
                    // Roots sink into a warm shade, tips catch clean light. Velvet stays even.
                    const double Glow=FMath::Lerp(.35*Growth.Calm,1.,S);
                    const double Light=Tone*(1.-.06*Growth.Fluff*(1.-S));
                    const FColor Shown(Dip(Dye.X,Light*FMath::Lerp(.87,1.06,Glow),S),
                        Dip(Dye.Y,Light*FMath::Lerp(.82,1.05,Glow),.85*S),
                        Dip(Dye.Z,Light*FMath::Lerp(.78,1.025,Glow),.6*S),255);
                    for (int32 Rim=-1;Rim<=(bTip ? -1 : 1);Rim+=2)
                    {
                        // Normals round over the whole lock and only slightly over each ribbon.
                        const double Bend=(bTip ? 0. : .26*Rim)-.55*Free*Across;
                        P.Add(Point+Span*(Half*Rim));
                        N.Add((Up+Along*(.2*S)+Side*Bend).GetSafeNormal(UE_SMALL_NUMBER,Up));
                        C.Add(Shown);
                        UV.Emplace(S,Vary);
                        T.Emplace(Along,false);
                    }
                }
                for (int32 Rung=0;Rung<Rungs;++Rung)
                {
                    const int32 At=First+2*Rung;
                    I.Append({At,At+1,At+2});
                    if (Rung+1<Rungs) I.Append({At+1,At+3,At+2});
                }
            }
        }
        return Spent;
    }
}

void AClawStage::Shave(FClawSlot& Slot)
{
    if (Slot.Fuzz) Slot.Fuzz->DestroyComponent();
    Slot.Fuzz=nullptr;
    Slot.FuzzKey=0;
    Slot.Tier=0;
    Slot.Idle=0;
}

void AClawStage::GroomCats(const FVector& Eye,double Lens,double Density,bool bPortrait)
{
    // Frames that a hidden or needlessly thick coat is kept, so cuts back and forth stay free.
    constexpr int32 Patience=240;
    struct FNear { FClawSlot* Slot; double Range; uint32 Id,Stamp; bool bSleek=false; int32 Goal=0,Rank=0; };
    TArray<FNear> Order;
    // Distance as seen through the normal follow lens, so a long lens counts as close.
    const double Spread=FMath::Tan(.5*Lens);
    const double Zoom=Spread/.4645;
    const FVector Facing=Camera->GetActorForwardVector();
    for (auto& Pair:Parts)
    {
        FClawSlot& Slot=Pair.Value;
        const uint32 Stamp=(Slot.Key<<3)|((Slot.Flags>>5)&7u);
        const bool bFurry=Density>0. && Strand && Slot.Model && (Slot.Flags&16)!=0 && Slot.Look==Fur.Get();
        const FProcMeshSection* Hide=bFurry ? Slot.Model->GetProcMeshSection(0) : nullptr;
        const ClawFur::FCoat& Coat=ClawFur::Coats[Hide ? ClawFur::ReadBreed(Hide->ProcVertexBuffer) : 0];
        const bool bGrows=bFurry && Coat.Rate>0.;
        // A new mesh in the same region keeps its old coat until the new one is ready.
        if (Slot.Tier && (!bGrows || ((Slot.FuzzKey^Stamp)&7u)!=0)) Shave(Slot);
        if (!bGrows) continue;
        // Groomed parts keep a slight advantage, which stops two cats trading places.
        const FVector Offset=Slot.Model->GetComponentLocation()-Eye;
        const double Range=Offset.Size()*Zoom*(Slot.Tier ? .92 : 1.);
        // A cone around the picture, wide enough for 32:9, plus a margin for quick turns.
        const double Ahead=Offset|Facing;
        const bool bSeen=Ahead>-90. && (Offset-Facing*Ahead).Size()<3.7*Spread*FMath::Max(Ahead,0.)+90.;
        if (!bSeen || Range>800.)
        {
            if (Slot.Tier && ++Slot.Idle>Patience) Shave(Slot);
            continue;
        }
        Order.Add({&Slot,Range,Pair.Key,Stamp,Coat.Length<ClawFur::Sleek});
    }
    Order.Sort([](const FNear& Left,const FNear& Right){return Left.Range<Right.Range;});
    if (!Brush) Brush=MakeShared<FClawComb>();
    TArray<FNear> Tasks;
    int32 Fine=0,Follow=0,Distant=0;
    for (FNear& Item:Order)
    {
        FClawSlot& Slot=*Item.Slot;
        // One cat has at most twelve furry parts. Only portraits and real closeups get the full coat.
        int32 Want=0;
        if (Item.Range<(bPortrait ? 210. : 100.)*(Slot.Tier==3 ? 1.2 : 1.) && Fine<14) {Want=3;++Fine;}
        else if (Item.Range<(Slot.Tier>1 ? 420. : 340.) && Follow<24) {Want=2;++Follow;}
        else if (!Item.bSleek && Item.Range<(Slot.Tier ? 800. : 660.) && Distant<36) {Want=1;++Distant;}
        const bool bBusy=Brush->Tier>0 && Brush->Owner==Item.Id && Brush->Stamp==Item.Stamp;
        const bool bStale=Slot.Tier>0 && Slot.FuzzKey!=Item.Stamp;
        // A thicker coat is already paid for. Thin it out only when the lower wish lasts.
        if (Want>=Slot.Tier) Slot.Idle=0;
        else if (!bStale && ++Slot.Idle<=Patience) Want=Slot.Tier;
        if (!bBusy && !bStale && Want==Slot.Tier) continue;
        if (!bBusy && !Want) {Shave(Slot);continue;}
        // Bare skin gets the light coat first and is refined afterwards.
        Item.Goal=Slot.Tier ? Want : 1;
        // Finish the open coat, then near bare or outdated skin, upgrades, distant cats, downgrades.
        Item.Rank=bBusy ? 0 : bStale ? 1 : !Slot.Tier ? (Want>1 ? 1 : 3) : Want>Slot.Tier ? 2 : 4;
        Tasks.Add(Item);
    }
    Tasks.StableSort([](const FNear& One,const FNear& Two){return One.Rank<Two.Rank;});
    // Fibres per frame. A portrait has no aiming to disturb and may fill in faster.
    int32 Budget=bPortrait ? 6000 : 3500;
    for (const FNear& Task:Tasks)
    {
        if (Budget<=0) break;
        FClawSlot& Slot=*Task.Slot;
        const FProcMeshSection* Skin=Slot.Model->GetProcMeshSection(0);
        if (!Skin) continue;
        const TArray<FProcMeshVertex>& V=Skin->ProcVertexBuffer;
        if (Task.Rank>0)
        {
            Brush->Owner=Task.Id;
            Brush->Stamp=Task.Stamp;
            Brush->Tier=Task.Goal;
            ClawFur::Begin(*Brush,V,Density);
        }
        Budget-=ClawFur::Step(*Brush,V,Task.Stamp&7u,Budget);
        // Not finished: go on next frame. The old coat stays up meanwhile.
        if (Brush->Next+2<V.Num()) break;
        if (!Slot.Fuzz)
        {
            // A child with an identity transform follows each joint without extra updates.
            Slot.Fuzz=MakeMesh();
            Slot.Fuzz->AttachToComponent(Slot.Model,FAttachmentTransformRules::KeepRelativeTransform);
            Slot.Fuzz->SetMaterial(0,Strand);
            Slot.Fuzz->SetCastShadow(false);
            Slot.Fuzz->SetVisibleInRayTracing(false);
        }
        if (Brush->P.IsEmpty()) Slot.Fuzz->ClearAllMeshSections();
        else Slot.Fuzz->CreateMeshSection(0,Brush->P,Brush->I,Brush->N,Brush->UV,{}, {}, {},Brush->C,Brush->T,false);
        Slot.FuzzKey=Task.Stamp;
        Slot.Tier=Brush->Tier;
        Slot.Idle=0;
        Brush->Tier=0;
        // The upload counts too, so a full portrait head ends the work of its frame.
        Budget-=Brush->P.Num()/16;
    }
}

// Which part belongs to which cat. The receipt on the back of a debtor hangs on this.
namespace ClawCrew
{
    enum EDuty : uint8 { Nothing,Shell,Torso };

    // Limits in Unreal units. Tools/TeamRead70.test.cjs holds the real rigs against these numbers.
    // A part joins the nearest cat within Reach if the next one is at least Apart farther away.
    constexpr double Reach=44.,Apart=12.,Stray=80.;
    // Least half size of a torso without coat bits, and its largest distance from the cat.
    constexpr double TorsoX=16.,TorsoY=11.,TorsoZ=11.,TorsoGap=16.;

    struct FMate
    {
        FVector Spot=FVector::ZeroVector;
        int32 Id=INDEX_NONE;
        bool bBoxed=false;
    };

    // The part of a cat that a slot shows. Scene.cjs marks furry skins. A Sphynx has none, so its
    // head and ears are known by the breed mark and its torso by size and place behind the joint.
    static EDuty Classify(const FClawSlot& Slot,const FProcMeshSection& Skin,const FVector& Spot)
    {
        if (!(Slot.Flags&8u)) return Nothing;
        const uint32 Region=(Slot.Flags>>5)&7u;
        if (Slot.Flags&16u)
        {
            if (Region==0 || Region==ClawFur::Jacketed || Region==ClawFur::BodyLong) return Torso;
            return Region==ClawFur::HeadShort || Region==ClawFur::HeadLong || Region==ClawFur::EarRegion ? Shell : Nothing;
        }
        // Eyes and pupils.
        if (Slot.Flags&96u) return Nothing;
        const FVector Half=Skin.SectionLocalBox.GetExtent(),Lead=Slot.Goal.GetTranslation()-Spot;
        // The scarf is nearly as large, but it hangs in front of the joint.
        if (Half.X>=TorsoX && Half.Y>=TorsoY && Half.Z>=TorsoZ && Lead.Size()<=TorsoGap
            && (Lead|Slot.Goal.GetUnitAxis(EAxis::X))<0.) return Torso;
        return ClawFur::ReadBreed(Skin.ProcVertexBuffer)>0 ? Shell : Nothing;
    }

    // Finds the cat of a part and remembers it, so two cats in a scuffle never trade parts.
    // Without a clear answer the part stays unassigned until there is one.
    static const FMate* Enlist(FClawSlot& Slot,const FProcMeshSection& Skin,TConstArrayView<FMate> Mates)
    {
        const FVector Place=Slot.Goal.GetTranslation();
        if (Slot.Crew!=INDEX_NONE)
        {
            const FMate* Own=nullptr;
            for (const FMate& Mate:Mates) if (Mate.Id==Slot.Crew) Own=&Mate;
            // The body of a fallen cat must not join a neighbour.
            if (!Own) return nullptr;
            if (FVector::Dist(Own->Spot,Place)<=Stray) return Own;
            Slot.Crew=INDEX_NONE;
            Slot.Duty=Nothing;
        }
        const FMate* Best=nullptr;
        double Least=UE_BIG_NUMBER,Next=UE_BIG_NUMBER;
        for (const FMate& Mate:Mates)
        {
            const double Gap=FVector::Dist(Mate.Spot,Place);
            if (Gap<Least) {Next=Least;Least=Gap;Best=&Mate;}
            else Next=FMath::Min(Next,Gap);
        }
        if (!Best || Least>Reach || Next<Least+Apart) return nullptr;
        const EDuty Duty=Classify(Slot,Skin,Best->Spot);
        if (Duty==Nothing) return nullptr;
        Slot.Crew=Best->Id;
        Slot.Duty=Duty;
        return Best;
    }
}

// Only the receipt on a back needs to know which part belongs to which cat. The team of a cat is
// told by the coloured name above it, see DrawCatTags() in ClawHUD.cpp, and by its scarf.
void AClawStage::FindCrews(const FJsonObject& Frame,const FVector& Eye,bool bPortrait)
{
    using namespace ClawCrew;
    // The field only exists with the house rule, and is null while nobody owes anything.
    if (!Frame.HasField(TEXT("bill"))) return;
    const TArray<TSharedPtr<FJsonValue>>* List=nullptr;
    TArray<FMate,TInlineAllocator<16>> Mates;
    if (Frame.TryGetArrayField(TEXT("cats"),List) && List) for (const TSharedPtr<FJsonValue>& Item:*List)
    {
        const TSharedPtr<FJsonObject>* Cat=nullptr;
        if (!Item.IsValid() || !Item->TryGetObject(Cat) || !Cat || !Cat->IsValid()) continue;
        FMate Mate;
        bool bAlive=false;
        double X=0.,Y=0.,Z=0.;
        (*Cat)->TryGetBoolField(TEXT("alive"),bAlive);
        (*Cat)->TryGetBoolField(TEXT("box"),Mate.bBoxed);
        if (!bAlive || !(*Cat)->TryGetNumberField(TEXT("id"),Mate.Id)
            || !(*Cat)->TryGetNumberField(TEXT("x"),X) || !(*Cat)->TryGetNumberField(TEXT("y"),Y) || !(*Cat)->TryGetNumberField(TEXT("z"),Z)) continue;
        Mate.Spot=FVector(2.*X,2.*Z,2.*Y);
        Mates.Add(Mate);
    }
    for (auto& Pair:Parts)
    {
        FClawSlot& Slot=Pair.Value;
        if (!Slot.Model || !(Slot.Flags&8u)) continue;
        const FProcMeshSection* Skin=Slot.Model->GetProcMeshSection(0);
        const FMate* Mate=Skin && !Skin->ProcVertexBuffer.IsEmpty() ? Enlist(Slot,*Skin,Mates) : nullptr;
        // A cat that fades in front of the lens or sits in its box loses the receipt with its coat.
        // Near the shoulder the slip would be as large as the launcher.
        const double Leave=Slot.bBack?342.:394.;
        Slot.bBack=Mate && !Mate->bBoxed && Slot.Tint.A>=.995f && Slot.Duty==Torso && !bPortrait
            && FVector::DistSquared(Eye,Mate->Spot)>Leave*Leave;
    }
}

#if WITH_DEV_AUTOMATION_TESTS
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawCrewTest,"Clawtillery.Stage.CatParts",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawCrewTest::RunTest(const FString&)
{
    using namespace ClawCrew;
    // An ellipsoid with the radii of the core torso, wound like LoadGeometry().
    const FVector Radii(22.6,14.5,14.9);
    FProcMeshSection Skin;
    auto Point=[&](int32 Row,int32 Col)
    {
        const double A=UE_DOUBLE_PI*Row/12.,B=2.*UE_DOUBLE_PI*(Col%24)/24.;
        return FVector(FMath::Cos(A),FMath::Sin(A)*FMath::Cos(B),FMath::Sin(A)*FMath::Sin(B))*Radii;
    };
    auto Face=[&](const FVector& A,FVector B,FVector D)
    {
        if ((FVector::CrossProduct(D-A,B-A)|(A+B+D))<0.) Swap(B,D);
        for (const FVector& Place:{A,B,D})
        {
            FProcMeshVertex Vertex;
            Vertex.Position=Place;
            Skin.ProcIndexBuffer.Add(static_cast<uint32>(Skin.ProcVertexBuffer.Add(Vertex)));
            Skin.SectionLocalBox+=Place;
        }
    };
    for (int32 Row=0;Row<12;++Row) for (int32 Col=0;Col<24;++Col)
    {
        if (Row>0) Face(Point(Row,Col),Point(Row,Col+1),Point(Row+1,Col));
        if (Row<11) Face(Point(Row,Col+1),Point(Row+1,Col+1),Point(Row+1,Col));
    }

    // Two cats, the second one close enough to be mistaken.
    FMate Mates[2];
    Mates[0].Id=7;
    Mates[1].Id=8;Mates[1].Spot=FVector(10.,0.,0.);
    FClawSlot Slot;
    Slot.Flags=8u|16u;
    Slot.Goal=FTransform(FVector(4.,0.,0.));
    TestTrue(TEXT("An ambiguous part stays unassigned"),Enlist(Slot,Skin,Mates)==nullptr);
    Mates[1].Spot=FVector(100.,0.,0.);
    TestTrue(TEXT("A clear part joins its cat"),Enlist(Slot,Skin,Mates)==&Mates[0] && Slot.Duty==Torso);
    Mates[1].Spot=FVector(5.,0.,0.);
    TestTrue(TEXT("A scuffle does not swap cats"),Enlist(Slot,Skin,Mates)==&Mates[0]);
    TestTrue(TEXT("A fallen cat does not lend its body to a neighbour"),Enlist(Slot,Skin,MakeArrayView(Mates+1,1))==nullptr);
    // A Sphynx torso has no coat bits. The scarf is about as large, but lies ahead of the joint.
    Slot=FClawSlot();
    Slot.Flags=8u;
    Slot.Goal=FTransform(FVector(-7.,0.,-1.));
    TestTrue(TEXT("A bare torso is found by size and place"),Enlist(Slot,Skin,MakeArrayView(Mates,1))==&Mates[0] && Slot.Duty==Torso);
    Slot=FClawSlot();
    Slot.Flags=8u;
    Slot.Goal=FTransform(FVector(7.,0.,3.));
    TestTrue(TEXT("A scarf is not a torso"),Enlist(Slot,Skin,MakeArrayView(Mates,1))==nullptr);

    return true;
}
#endif
