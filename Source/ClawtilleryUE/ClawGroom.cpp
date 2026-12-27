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

// Team marking. Every cat wears three cloth badges cut in the shape of its team symbol, and a thin
// hull in the team colour stands behind its outline. Both are ordinary depth tested geometry on
// parts that are drawn anyway: no light, no shadow, no custom depth, nothing through terrain.
namespace ClawCrew
{
    enum EDuty : uint8 { Nothing,Shell,Torso };

    // Limits in Unreal units. Tools/TeamRead70.test.cjs holds the real rigs against these numbers.
    // A part joins the nearest cat within Reach if the next one is at least Apart farther away.
    constexpr double Reach=44.,Apart=12.,Stray=80.;
    // Least half size of a torso without coat bits, and its largest distance from the cat.
    constexpr double TorsoX=16.,TorsoY=11.,TorsoZ=11.,TorsoGap=16.;
    // The edge covers EdgeRows of 1080 picture rows, between EdgeLeast and EdgeMost units.
    constexpr double EdgeRows=2.8,EdgeLeast=.35,EdgeMost=7.5;
    // A jacket lies outside the skin and fibres stand off from it. The edge has to clear both.
    // The coat is measured per corner, PileMost only caps the ruff of the longest breeds.
    constexpr double Quilt=1.2,PileMost=4.5;
    // The hull sits this much farther from the lens than its part. Its picture stays the same, but
    // ears, jacket and cheeks now cover every line that would otherwise run across the cat.
    constexpr double Tuck=9.;
    // Skin vertices that may be wrapped per frame. One part always gets through.
    constexpr int32 EdgeBudget=16000;
    // Hull corners that may be sent again per frame because the distance or the coat has changed.
    constexpr int32 EdgeLoads=24000;
    // Mark on the ground: size of the cut, radius of the eight height samples, air above the ground,
    // deepest ground below the middle of a cat, and the largest step from the middle to a sample.
    constexpr double FootSize=26.,FootReach=33.,FootLift=1.2,FootDrop=44.,FootStep=36.;
    // Least and largest width of its coloured band. Void stands for a sample without ground.
    constexpr double BandLeast=2.4,BandMost=7.,Void=-1.e9;
    // Air between the coat and a badge, and the largest radius of any cut in badge sizes.
    constexpr double Clear=1.6,Widest=1.25;
    // Milk, ink and core follow each other inwards. A light and a dark ring keep the shape
    // readable on snow, on dark wood and on every coat, whatever colour the team picked.
    constexpr double InkRing=.88,CoreRing=.72;
    const FColor Ink(9,13,30),Milk(255,246,220);

    struct FMate
    {
        FVector Spot=FVector::ZeroVector;
        int32 Id=INDEX_NONE,Team=INDEX_NONE;
        bool bClear=false,bBoxed=false,bFooted=false;
        double Ground[9]={};
    };

    // Reads the optional field "ground" of a cat in the frame: nine absolute heights in simulation
    // units, Y up, like x, y and z of the cat. First the terrain below the middle, then eight points
    // at a radius of 16.5 around it, point K at x+16.5*cos(K*45 deg), z+16.5*sin(K*45 deg).
    // A point over an edge, a wall or water is null. The core leaves the whole field out unless the
    // cat is grounded on terrain, so jumps, knockback, crates and ferries carry no mark.
    static bool Footing(const FJsonObject& Cat,FMate& Mate)
    {
        const TArray<TSharedPtr<FJsonValue>>* Heights=nullptr;
        if (!Cat.TryGetArrayField(TEXT("ground"),Heights) || !Heights || Heights->Num()!=9) return false;
        for (int32 K=0;K<9;++K)
        {
            const TSharedPtr<FJsonValue>& Item=(*Heights)[K];
            double Height=0.;
            const bool bHit=Item.IsValid() && Item->TryGetNumber(Height) && FMath::IsFinite(Height);
            if (!K && !bHit) return false;
            Mate.Ground[K]=bHit && (!K || FMath::Abs(2.*Height-Mate.Ground[0])<=FootStep) ? 2.*Height : Void;
        }
        const double Drop=Mate.Spot.Z-Mate.Ground[0];
        return Drop>0. && Drop<=FootDrop;
    }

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

    // Finds the cat of a part and remembers it, so two cats in a scuffle never trade colours.
    // Without a clear answer the part stays unmarked until there is one.
    static const FMate* Enlist(FClawSlot& Slot,const FProcMeshSection& Skin,TConstArrayView<FMate> Mates)
    {
        const FVector Place=Slot.Goal.GetTranslation();
        if (Slot.Crew!=INDEX_NONE)
        {
            const FMate* Own=nullptr;
            for (const FMate& Mate:Mates) if (Mate.Id==Slot.Crew) Own=&Mate;
            // The body of a fallen cat must not join a neighbour from another team.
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

    // The edge shows the inside of a slightly larger skin. That needs a material which drops back
    // faces, because a two sided one would paint over the whole cat.
    static UMaterialInterface* RimBase(UMaterialInterface* First,UMaterialInterface* Second)
    {
        if (First && !First->IsTwoSided()) return First;
        return Second && !Second->IsTwoSided() ? Second : nullptr;
    }

    static double Width(double Range,double Lens)
    {
        return FMath::Clamp(EdgeRows*2.*FMath::Tan(.5*Lens)*Range/1080.,EdgeLeast,EdgeMost);
    }

    // Grows a box by Wide on every side. This bridges small changes of distance without an upload.
    static FTransform Swell(const FBox& Box,double Wide)
    {
        const FVector Half=Box.GetExtent().ComponentMax(FVector(.5));
        const FVector Grow=FVector::OneVector+FVector(Wide)/Half;
        return FTransform(FQuat::Identity,Box.GetCenter()*(FVector::OneVector-Grow),Grow);
    }

    // Moves a hull away from the lens and enlarges it around the lens by the same share. Each corner
    // slides along its own line of sight, so the outline keeps its place and width in the picture.
    static FTransform Recede(const FTransform& Hull,const FVector& LocalEye,double Range)
    {
        const double Share=1.+Tuck/FMath::Max(Range,60.);
        return FTransform(FQuat::Identity,Hull.GetTranslation()*Share+LocalEye*(1.-Share),Hull.GetScale3D()*Share);
    }

    struct FHull
    {
        TArray<FVector> P,N;
        TArray<double> Room;
        TArray<int32> I;
        FBox Box=FBox(ForceInit);

        FVector Face(int32 K,double Share) const
        {
            auto Moved=[&](int32 J){return P[I[J]]+N[I[J]]*(Room[I[J]]*Share);};
            const FVector A=Moved(K);
            return FVector::CrossProduct(Moved(K+1)-A,Moved(K+2)-A);
        }
        // A triangle that turns over would show team colour on the near side of the cat.
        bool Folds(int32 K) const
        {
            const FVector Flat=Face(K,0.);
            // Without an area there is no side to turn.
            if (Flat.SizeSquared()<1.e-4) return false;
            return (Flat|Face(K,1.))<=0. || (Flat|Face(K,.4))<=0.;
        }
    };

    // The skin turned inside out. Only positions count here, so shared corners are merged. One
    // smoothed normal per corner keeps the hull closed and equally wide when it grows.
    static void Wrap(const TArray<FProcMeshVertex>& V,const TArray<uint32>& Order,FHull& Out)
    {
        // The grid also joins the two sides of a mirrored seam, which differ by rounding only.
        constexpr double Grid=64.;
        TMap<FIntVector,int32> Seen;
        Seen.Reserve(V.Num()/3);
        TArray<int32> Home;
        Home.Reserve(V.Num());
        for (const FProcMeshVertex& Point:V)
        {
            const FIntVector Cell(FMath::RoundToInt32(Point.Position.X*Grid),
                FMath::RoundToInt32(Point.Position.Y*Grid),FMath::RoundToInt32(Point.Position.Z*Grid));
            if (const int32* Known=Seen.Find(Cell)) {Home.Add(*Known);continue;}
            const int32 Fresh=Out.P.Add(Point.Position);
            Seen.Add(Cell,Fresh);
            Home.Add(Fresh);
        }
        // Whiskers are loose slivers, see Step(). A hull around them draws lines across the face.
        // Narrow strips that belong to a larger surface, such as the rim of an ear, stay.
        TArray<bool> Firm;
        Firm.Init(false,Out.P.Num());
        for (int32 J=0;J+2<Order.Num();J+=3)
        {
            const int32 A=Home[Order[J]],B=Home[Order[J+1]],D=Home[Order[J+2]];
            const FVector One=Out.P[B]-Out.P[A],Two=Out.P[D]-Out.P[A];
            const double Long=FMath::Sqrt(FMath::Max3(One.SizeSquared(),Two.SizeSquared(),(Two-One).SizeSquared()));
            if (FVector::CrossProduct(One,Two).Size()>.26*Long) Firm[A]=Firm[B]=Firm[D]=true;
        }
        Out.I.Reserve(Order.Num());
        for (int32 J=0;J+2<Order.Num();J+=3)
        {
            const int32 A=Home[Order[J]],B=Home[Order[J+1]],D=Home[Order[J+2]];
            if (A!=B && B!=D && D!=A && (Firm[A] || Firm[B] || Firm[D])) Out.I.Append({A,D,B});
        }
        for (const int32 J:Out.I) Out.Box+=Out.P[J];
        const FVector Middle=Out.Box.IsValid ? Out.Box.GetCenter() : FVector::ZeroVector;
        TArray<FVector> Sum;
        Sum.Init(FVector::ZeroVector,Out.P.Num());
        for (int32 K=0;K+2<Out.I.Num();K+=3)
        {
            const FVector A=Out.P[Out.I[K]];
            const FVector Face=FVector::CrossProduct(Out.P[Out.I[K+1]]-A,Out.P[Out.I[K+2]]-A);
            for (int32 J=K;J<K+3;++J) Sum[Out.I[J]]+=Face;
        }
        Out.N.SetNumUninitialized(Out.P.Num());
        for (int32 J=0;J<Out.P.Num();++J)
            Out.N[J]=Sum[J].GetSafeNormal(UE_SMALL_NUMBER,(Out.P[J]-Middle).GetSafeNormal(UE_SMALL_NUMBER,FVector::UpVector));
        Sum=Out.N;
        for (int32 K=0;K+2<Out.I.Num();K+=3)
        {
            const FVector Mean=(Out.N[Out.I[K]]+Out.N[Out.I[K+1]]+Out.N[Out.I[K+2]])/3.;
            for (int32 J=K;J<K+3;++J) Sum[Out.I[J]]+=Mean*.5;
        }
        for (int32 J=0;J<Out.P.Num();++J) Out.N[J]=Sum[J].GetSafeNormal(UE_SMALL_NUMBER,Out.N[J]);
    }

    // Finds how far every corner may move. Eye sockets, mouth and neck are hollow, there a wide hull
    // would run through itself. Such corners stop early and the open skin around them hides that.
    static void Loosen(FHull& Hull,double Most)
    {
        Hull.Room.Init(Most,Hull.P.Num());
        TArray<bool> Tight;
        for (int32 Pass=0;Pass<6;++Pass)
        {
            Tight.Init(false,Hull.P.Num());
            bool bFold=false;
            for (int32 K=0;K+2<Hull.I.Num();K+=3)
            {
                if (!Hull.Folds(K)) continue;
                bFold=true;
                for (int32 J=K;J<K+3;++J) Tight[Hull.I[J]]=true;
            }
            if (!bFold) return;
            for (int32 J=0;J<Tight.Num();++J) if (Tight[J]) Hull.Room[J]*=.6;
        }
        TArray<int32> Sound;
        Sound.Reserve(Hull.I.Num());
        for (int32 K=0;K+2<Hull.I.Num();K+=3)
            if (!Hull.Folds(K)) Sound.Append({Hull.I[K],Hull.I[K+1],Hull.I[K+2]});
        Hull.I=MoveTemp(Sound);
    }

    // Stores the hull in its slot, with the height of the coat that Step() combs over each corner.
    static void Line(const FHull& Hull,uint32 Flags,const TArray<FProcMeshVertex>& V,TArray<FClawHem>& Out)
    {
        const uint32 Region=(Flags>>5)&7u;
        const ClawFur::FCoat& Coat=ClawFur::Coats[ClawFur::ReadBreed(V)];
        const bool bFurry=(Flags&16u)!=0 && Coat.Rate>0.;
        FVector Axis=FVector::ZeroVector;
        for (const FVector& Point:Hull.P) Axis+=Point;
        Axis=Axis.GetSafeNormal(UE_SMALL_NUMBER,FVector::UpVector);
        double Tip=1.;
        for (const FVector& Point:Hull.P) Tip=FMath::Max(Tip,Point|Axis);
        TArray<double> Fur,Share;
        Fur.Init(0.,Hull.P.Num());
        if (bFurry) for (int32 J=0;J<Hull.P.Num();++J)
        {
            ClawFur::FGrowth Growth;
            const FVector& Point=Hull.P[J];
            if (!ClawFur::Grow(Region,Coat,(Point|Axis)/Tip,Point,Hull.N[J],Axis,Growth)) continue;
            // Longest usual fibre of a lock, plus what a straight one gains over a round body.
            Fur[J]=FMath::Min(PileMost,1.35*Growth.Length*Growth.Lift+.02*Growth.Length*Growth.Length);
        }
        // Even out the step between bare and furry skin.
        TArray<double> Blend=Fur;
        Share.Init(1.,Hull.P.Num());
        if (bFurry) for (int32 K=0;K+2<Hull.I.Num();K+=3)
        {
            const double Mean=(Fur[Hull.I[K]]+Fur[Hull.I[K+1]]+Fur[Hull.I[K+2]])/3.;
            for (int32 J=K;J<K+3;++J) {Blend[Hull.I[J]]+=.5*Mean;Share[Hull.I[J]]+=.5;}
        }
        Out.Reset(Hull.P.Num());
        for (int32 J=0;J<Hull.P.Num();++J)
        {
            FClawHem& Corner=Out.AddDefaulted_GetRef();
            Corner.Home=FVector3f(Hull.P[J]);
            Corner.Away=FVector3f(Hull.N[J]);
            Corner.Fur=static_cast<float>(Blend[J]/Share[J]);
            Corner.Room=static_cast<float>(Hull.Room[J]);
        }
    }

    // Places all corners Wide outside of the jacket or the fibres, whichever stands off farther.
    static void Spread(const TArray<FClawHem>& Hem,double Wide,double Pad,bool bFur,TArray<FVector>& P)
    {
        P.Reset(Hem.Num());
        for (const FClawHem& Corner:Hem)
        {
            const double Cover=FMath::Max(Pad,bFur ? static_cast<double>(Corner.Fur) : 0.);
            P.Add(FVector(Corner.Home)+FVector(Corner.Away)*FMath::Min(Wide+Cover,static_cast<double>(Corner.Room)));
        }
    }

    // Same order as TeamMark() in ClawHUD.cpp: circle, square, triangle, diamond. The radii give
    // all four cuts about the same weight.
    struct FCut { int32 Corners; double Turn,Radius; };
    constexpr FCut Cuts[4]={{16,0.,1.},{4,.25*UE_DOUBLE_PI,1.245},{3,.5*UE_DOUBLE_PI,1.2},{4,.5*UE_DOUBLE_PI,Widest}};

    // Places on the torso, X forward and Z up from its joint. Floor is the least distance of the
    // badge plane from the joint, Most the largest one, Wall the depth of the hem behind it.
    struct FSeat { FVector Normal,Home; double Size,Floor,Most,Wall; };
    static TConstArrayView<FSeat> Seats()
    {
        // The flanks lean back and up, so the follow camera, the overview and a rival at the side
        // all look at them. They end behind the emblem of a jacket. The third hangs on the chest.
        static const FSeat List[]={
            {FVector(-.45,.78,.434).GetSafeNormal(),FVector(-15.,11.,6.6),10.,19.,23.,5.6},
            {FVector(-.45,-.78,.434).GetSafeNormal(),FVector(-15.,-11.,6.6),10.,19.,23.,5.6},
            {FVector(.97,0.,.24).GetSafeNormal(),FVector(25.,0.,-4.4),6.4,25.,29.,4.}};
        return MakeArrayView(List);
    }

    // Long coats need more room than short ones, so measure the skin below the badge.
    static double Rest(const FSeat& Seat,const TArray<FProcMeshVertex>& V)
    {
        double Far=Seat.Floor;
        for (const FProcMeshVertex& Point:V)
        {
            const double Out=(Point.Position|Seat.Normal)+Clear;
            if (Out<=Far) continue;
            const FVector Off=Point.Position-Seat.Home;
            if ((Off-Seat.Normal*(Off|Seat.Normal)).SizeSquared()<FMath::Square(Widest*Seat.Size)) Far=Out;
        }
        return FMath::Min(Far,Seat.Most);
    }

    struct FSheet
    {
        TArray<FVector> P,N;
        TArray<FColor> C;
        TArray<int32> I;

        // Winds each triangle like LoadGeometry(), with its front towards Out.
        void Add(const FVector& A,FVector B,FVector D,const FVector& Out,const FColor& Dye)
        {
            if ((FVector::CrossProduct(D-A,B-A)|Out)<0.) Swap(B,D);
            for (const FVector& Point:{A,B,D})
            {
                I.Add(P.Num());
                P.Add(Point);N.Add(Out);C.Add(Dye);
            }
        }
        void Quad(const FVector& A,const FVector& B,const FVector& D,const FVector& E,const FVector& Out,const FColor& Dye)
        {
            Add(A,B,D,Out,Dye);
            Add(A,D,E,Out,Dye);
        }
        void Upload(UProceduralMeshComponent& Model,int32 Section) const
        {
            TArray<FVector2D> UV;
            UV.Reserve(P.Num());
            for (const FVector& Point:P) UV.Emplace(Point.X/200.,Point.Y/200.);
            Model.CreateMeshSection(Section,P,I,N,UV,{}, {}, {},C,{},false);
        }
        // The indices only count up, so a sheet of the same size just replaces its vertices.
        void Refresh(UProceduralMeshComponent& Model,int32 Section,UMaterialInterface* Look) const
        {
            const FProcMeshSection* Old=Model.GetProcMeshSection(Section);
            const int32 Before=Old ? Old->ProcVertexBuffer.Num() : 0;
            if (P.IsEmpty())
            {
                if (Before>0) Model.ClearMeshSection(Section);
                return;
            }
            if (Before==P.Num())
            {
                const TArray<FVector2D> NoUV;
                Model.UpdateMeshSection(Section,P,N,NoUV,NoUV,NoUV,NoUV,C,TArray<FProcMeshTangent>());
            }
            else Upload(Model,Section);
            Model.SetMaterial(Section,Look);
        }
    };

    // Puts a point, given relative to the cat, on the sampled ground. False where a sample is missing.
    static bool Lay(const FClawFoot& Foot,FVector& Point)
    {
        const double Turn=FMath::Atan2(Point.Y,Point.X)/(.25*UE_DOUBLE_PI)+8.;
        const int32 K=FMath::FloorToInt32(Turn);
        const double One=Foot.Ground[1+(K&7)],Two=Foot.Ground[1+((K+1)&7)];
        if (FMath::Min(One,Two)<=Void) return false;
        const double Out=FMath::Min(1.,Point.Size2D()/FootReach);
        Point=FVector(Foot.Spot.X+Point.X,Foot.Spot.Y+Point.Y,
            FMath::Lerp(Foot.Ground[0],FMath::Lerp(One,Two,Turn-K),Out)+FootLift);
        return true;
    }

    // An open ring in the cut of the team. Ink on both sides keeps it apart from a floor in the same
    // colour. It follows the ground and leaves out every piece that would hang over an edge.
    static void Imprint(const FClawFoot& Foot,FSheet& Cloth,FSheet& Symbol)
    {
        const FCut& Cut=Cuts[Foot.Team&3];
        const int32 Steps=(15+Cut.Corners)/Cut.Corners;
        const double Round=Cut.Radius*FootSize,Inner=Round*FMath::Cos(UE_DOUBLE_PI/Cut.Corners),Hem=.4*Foot.Band;
        const double Rings[4]={1.,1.-Hem/Inner,1.-(Hem+Foot.Band)/Inner,1.-(2.*Hem+Foot.Band)/Inner};
        auto Corner=[&](int32 K)
        {
            const double Angle=Foot.Turn+Cut.Turn+2.*UE_DOUBLE_PI*(K%Cut.Corners)/Cut.Corners;
            return FVector(FMath::Cos(Angle),FMath::Sin(Angle),0.)*Round;
        };
        for (int32 K=0;K<Cut.Corners;++K) for (int32 Step=0;Step<Steps;++Step)
        {
            const FVector From=Corner(K),To=Corner(K+1);
            const FVector A=FMath::Lerp(From,To,static_cast<double>(Step)/Steps),B=FMath::Lerp(From,To,(Step+1.)/Steps);
            for (int32 Ring=0;Ring<3;++Ring)
            {
                FVector Q[4]={A*Rings[Ring],B*Rings[Ring],B*Rings[Ring+1],A*Rings[Ring+1]};
                bool bHeld=true;
                for (FVector& Point:Q) bHeld=bHeld && Lay(Foot,Point);
                if (!bHeld) continue;
                if (Ring==1) Symbol.Quad(Q[0],Q[1],Q[2],Q[3],FVector::UpVector,FColor::White);
                else Cloth.Quad(Q[0],Q[1],Q[2],Q[3],FVector::UpVector,Ink);
            }
        }
    }

    // Cloth takes the neutral rings and the hem, Symbol the core that is dyed in the team colour.
    static void Embroider(int32 Team,const TArray<FProcMeshVertex>& V,FSheet& Cloth,FSheet& Symbol)
    {
        const FCut& Cut=Cuts[Team&3];
        for (const FSeat& Seat:Seats())
        {
            const FVector& Out=Seat.Normal;
            const FVector Heart=Seat.Home+Out*(Rest(Seat,V)-(Seat.Home|Out));
            const FVector Up=(FVector::UpVector-Out*Out.Z).GetSafeNormal();
            const FVector Side=FVector::CrossProduct(Up,Out);
            const FVector Back=Out*-Seat.Wall;
            auto Corner=[&](int32 K)
            {
                const double Angle=Cut.Turn+2.*UE_DOUBLE_PI*(K%Cut.Corners)/Cut.Corners;
                return (Side*FMath::Cos(Angle)+Up*FMath::Sin(Angle))*(Cut.Radius*Seat.Size);
            };
            for (int32 K=0;K<Cut.Corners;++K)
            {
                const FVector A=Corner(K),B=Corner(K+1);
                Cloth.Quad(Heart+A,Heart+B,Heart+B*InkRing,Heart+A*InkRing,Out,Milk);
                Cloth.Quad(Heart+A*InkRing,Heart+B*InkRing,Heart+B*CoreRing,Heart+A*CoreRing,Out,Ink);
                Cloth.Quad(Heart+A,Heart+B,Heart+B+Back,Heart+A+Back,(A+B).GetSafeNormal(),Ink);
                Symbol.Add(Heart,Heart+A*CoreRing,Heart+B*CoreRing,Out,FColor::White);
            }
        }
    }
}

void AClawStage::Unmark(FClawSlot& Slot)
{
    if (Slot.Edge) Slot.Edge->DestroyComponent();
    if (Slot.Patch) Slot.Patch->DestroyComponent();
    Slot.Edge=nullptr;
    Slot.Patch=nullptr;
    Slot.EdgeKey=0;
    Slot.PatchKey=0;
    Slot.EdgeWide=-1.f;
    Slot.bEdgeFur=false;
    Slot.Hem.Empty();
    Slot.HemBox=FBox(ForceInit);
    Slot.PatchTeam=INDEX_NONE;
    Slot.Crew=INDEX_NONE;
    Slot.Duty=ClawCrew::Nothing;
}

void AClawStage::TreadCrews(TArray<FClawFoot> Feet)
{
    using namespace ClawCrew;
    if (Feet.IsEmpty())
    {
        if (CrewFloor) CrewFloor->SetVisibility(false);
        CrewFeet.Reset();
        return;
    }
    bool bSame=CrewFloor && Feet.Num()==CrewFeet.Num();
    for (int32 K=0;bSame && K<Feet.Num();++K) bSame=Feet[K].Matches(CrewFeet[K]);
    if (bSame) return;
    if (!CrewFloor)
    {
        CrewFloor=MakeMesh();
        CrewFloor->SetCastShadow(false);
        CrewFloor->SetVisibleInRayTracing(false);
    }
    TArray<FSheet> Sheets;
    Sheets.SetNum(1+CrewPaint.Num());
    for (const FClawFoot& Foot:Feet) Imprint(Foot,Sheets[0],Sheets[1+Foot.Team]);
    for (int32 K=0;K<Sheets.Num();++K)
        Sheets[K].Refresh(*CrewFloor,K,K ? CrewPaint[K-1].Get() : CrewCloth.Get());
    CrewFloor->SetVisibility(true);
    CrewFeet=MoveTemp(Feet);
}

void AClawStage::MarkCrews(const FJsonObject& Frame,const FVector& Eye,double Lens,bool bPortrait)
{
    using namespace ClawCrew;
    const TArray<TSharedPtr<FJsonValue>>* List=nullptr;
    if (Solid && Frame.TryGetArrayField(TEXT("teams"),List) && List)
    {
        UMaterialInterface* Rim=RimBase(CrewRim,Solid);
        for (int32 K=0;K<List->Num();++K)
        {
            while (CrewHue.Num()<=K) {CrewHue.Add(FLinearColor::Transparent);CrewPaint.Add(nullptr);CrewEdge.Add(nullptr);}
            const TSharedPtr<FJsonObject>* Team=nullptr;
            FString Text;
            if (!(*List)[K].IsValid() || !(*List)[K]->TryGetObject(Team) || !Team || !Team->IsValid()
                || !(*Team)->TryGetStringField(TEXT("color"),Text)) continue;
            // The same numbers that Scene.cjs sends as the tint of the scarf.
            const FColor Raw=FColor::FromHex(Text);
            const FLinearColor Hue(Raw.R/255.f,Raw.G/255.f,Raw.B/255.f,1.f);
            if (CrewPaint[K] && CrewHue[K]==Hue) continue;
            CrewHue[K]=Hue;
            if (!CrewPaint[K]) CrewPaint[K]=UMaterialInstanceDynamic::Create(Solid,this);
            if (!CrewEdge[K] && Rim) CrewEdge[K]=UMaterialInstanceDynamic::Create(Rim,this);
            // A little glow keeps the hue on the shaded side. It is far below the bloom.
            for (UMaterialInstanceDynamic* Paint:{CrewPaint[K].Get(),CrewEdge[K].Get()})
            {
                if (!Paint) continue;
                Paint->SetVectorParameterValue(TEXT("Tint"),Hue);
                if (Paint!=CrewEdge[K].Get())
                {
                    Paint->SetScalarParameterValue(TEXT("Opacity"),1.f);
                    Paint->SetScalarParameterValue(TEXT("Glow"),.12f);
                }
            }
        }
        if (!CrewCloth)
        {
            CrewCloth=UMaterialInstanceDynamic::Create(Solid,this);
            CrewCloth->SetVectorParameterValue(TEXT("Tint"),FLinearColor::White);
            CrewCloth->SetScalarParameterValue(TEXT("Opacity"),1.f);
            CrewCloth->SetScalarParameterValue(TEXT("Glow"),.08f);
            if (!Rim) UE_LOG(LogTemp,Warning,TEXT("Teamkante aus: Einseitiges Material M_CrewRim fehlt."));
        }
    }
    TArray<FMate,TInlineAllocator<16>> Mates;
    if (Frame.TryGetArrayField(TEXT("cats"),List) && List) for (const TSharedPtr<FJsonValue>& Item:*List)
    {
        const TSharedPtr<FJsonObject>* Cat=nullptr;
        if (!Item.IsValid() || !Item->TryGetObject(Cat) || !Cat || !Cat->IsValid()) continue;
        FMate Mate;
        // Without a verdict a cat counts as covered, as in ClawPyro.cpp.
        bool bAlive=false,bCovered=true;
        double X=0.,Y=0.,Z=0.;
        (*Cat)->TryGetBoolField(TEXT("alive"),bAlive);
        (*Cat)->TryGetBoolField(TEXT("covered"),bCovered);
        (*Cat)->TryGetBoolField(TEXT("box"),Mate.bBoxed);
        if (!bAlive || !(*Cat)->TryGetNumberField(TEXT("id"),Mate.Id) || !(*Cat)->TryGetNumberField(TEXT("team"),Mate.Team)
            || !(*Cat)->TryGetNumberField(TEXT("x"),X) || !(*Cat)->TryGetNumberField(TEXT("y"),Y) || !(*Cat)->TryGetNumberField(TEXT("z"),Z)) continue;
        Mate.Spot=FVector(2.*X,2.*Z,2.*Y);
        Mate.bClear=!bCovered;
        Mate.bFooted=Footing(**Cat,Mate);
        Mates.Add(Mate);
    }
    auto Attach=[&](FClawSlot& Slot)
    {
        UProceduralMeshComponent* Child=MakeMesh();
        Child->AttachToComponent(Slot.Model,FAttachmentTransformRules::KeepRelativeTransform);
        Child->SetCastShadow(false);
        Child->SetVisibleInRayTracing(false);
        return Child;
    };
    // The symbols on the ground stand upright in the picture, so a square never reads as a diamond.
    const FVector Right=Camera->GetActorRightVector();
    const double Upright=FMath::Atan2(Right.Y,Right.X)-UE_DOUBLE_PI;
    TArray<FClawFoot> Feet;
    int32 Budget=EdgeBudget,Loads=EdgeLoads;
    for (auto& Pair:Parts)
    {
        FClawSlot& Slot=Pair.Value;
        if (!Slot.Model || !(Slot.Flags&8u)) continue;
        const FProcMeshSection* Skin=Slot.Model->GetProcMeshSection(0);
        const FMate* Mate=Skin && !Skin->ProcVertexBuffer.IsEmpty() ? Enlist(Slot,*Skin,Mates) : nullptr;
        // A cat that fades in front of the lens or sits in its box loses the marking with its coat.
        const bool bWorn=Mate && !Mate->bBoxed && Slot.Tint.A>=.995f && CrewPaint.IsValidIndex(Mate->Team) && CrewPaint[Mate->Team];
        // The badge lies on the torso inside the silhouette of the head, so the depth buffer alone
        // decides. The edge stands a little outside and must not peek over cover on its own.
        const bool bPatch=bWorn && Slot.Duty==Torso;
        const bool bEdge=bWorn && Mate->bClear && !bPortrait && CrewEdge[Mate->Team];
        if (bPatch && (Slot.PatchKey!=Slot.Key || Slot.PatchTeam!=Mate->Team))
        {
            FSheet Cloth,Symbol;
            Embroider(Mate->Team,Skin->ProcVertexBuffer,Cloth,Symbol);
            if (!Slot.Patch) Slot.Patch=Attach(Slot);
            Cloth.Upload(*Slot.Patch,0);
            Symbol.Upload(*Slot.Patch,1);
            Slot.Patch->SetMaterial(0,CrewCloth);
            Slot.Patch->SetMaterial(1,CrewPaint[Mate->Team]);
            Slot.PatchKey=Slot.Key;
            Slot.PatchTeam=Mate->Team;
        }
        // Only a cat that is drawn, in free sight and on real ground gets a mark below it.
        if (bPatch && Mate->bClear && Mate->bFooted && !bPortrait
            && !Feet.ContainsByPredicate([&](const FClawFoot& Foot){return Foot.Id==Mate->Id;}))
        {
            FClawFoot& Foot=Feet.AddDefaulted_GetRef();
            Foot.Spot=Mate->Spot;
            for (int32 K=0;K<9;++K) Foot.Ground[K]=Mate->Ground[K];
            Foot.Turn=Upright;
            Foot.Band=FMath::Clamp(1.6*Width(FVector::Dist(Mate->Spot,Eye),Lens),BandLeast,BandMost);
            Foot.Id=Mate->Id;
            Foot.Team=Mate->Team;
        }
        bool bShown=false;
        if (bEdge)
        {
            const double Range=FVector::Dist(Slot.Goal.GetTranslation(),Eye),Wide=Width(Range,Lens);
            const bool bQuilt=Slot.Duty==Torso && (!(Slot.Flags&16u) || ((Slot.Flags>>5)&7u)==ClawFur::Jacketed);
            const bool bFur=Slot.Tier>0,bNew=Slot.EdgeKey!=Slot.Key && Budget>0;
            // The vertices carry most of the width, the transform the rest. So they are sent again
            // only when the distance changes by about a fifth or the fibres come and go.
            const bool bStale=Slot.EdgeWide<0.f || Wide<Slot.EdgeWide || Wide>1.5*Slot.EdgeWide || Slot.bEdgeFur!=bFur;
            if (bNew || (Slot.Edge && bStale && Loads>0))
            {
                FHull Hull;
                if (bNew)
                {
                    Budget-=Skin->ProcVertexBuffer.Num();
                    Wrap(Skin->ProcVertexBuffer,Skin->ProcIndexBuffer,Hull);
                    Loosen(Hull,EdgeMost+PileMost);
                    Line(Hull,Slot.Flags,Skin->ProcVertexBuffer,Slot.Hem);
                    Slot.HemBox=Hull.Box;
                    Slot.EdgeKey=Slot.Key;
                }
                Loads-=Slot.Hem.Num();
                Slot.EdgeWide=static_cast<float>(.85*Wide);
                Slot.bEdgeFur=bFur;
                // Every point looks up, so the edge has one even tone around the whole cat.
                TArray<FVector> P,N;
                TArray<FColor> C;
                Spread(Slot.Hem,Slot.EdgeWide,bQuilt ? Quilt : 0.,bFur,P);
                N.Init(FVector::UpVector,P.Num());
                C.Init(FColor::White,P.Num());
                if (bNew)
                {
                    if (!Slot.Edge) Slot.Edge=Attach(Slot);
                    Slot.Edge->CreateMeshSection(0,P,Hull.I,N,{}, {}, {}, {},C,{},false);
                    Slot.Edge->SetMaterial(0,CrewEdge[Mate->Team]);
                }
                else
                {
                    const TArray<FVector2D> NoUV;
                    Slot.Edge->UpdateMeshSection(0,P,N,NoUV,NoUV,NoUV,NoUV,C,TArray<FProcMeshTangent>());
                }
            }
            // After a cut to a close view a hull from afar stays out for the frames until its turn.
            bShown=Slot.Edge && Slot.EdgeWide>0.f && Wide>.7*Slot.EdgeWide;
            if (bShown)
            {
                const FTransform Seat=Recede(Swell(Slot.HemBox,FMath::Max(0.,Wide-Slot.EdgeWide)),
                    Slot.Goal.InverseTransformPosition(Eye),Range);
                // Nobody sees less than this, and a resting camera sends no update at all.
                const FTransform Now=Slot.Edge->GetRelativeTransform();
                if (!Now.GetTranslation().Equals(Seat.GetTranslation(),.15) || !Now.GetScale3D().Equals(Seat.GetScale3D(),.006))
                    Slot.Edge->SetRelativeTransform(Seat);
            }
        }
        if (Slot.Edge) Slot.Edge->SetVisibility(bShown);
        // Near the shoulder the badge was as large as the launcher. Keep the colour rim,
        // ground symbol and HUD, leave the foreground silhouette and portraits unobstructed.
        if (Slot.Patch)
        {
            const double Leave=Slot.Patch->IsVisible()?342.:394.;
            Slot.Patch->SetVisibility(bPatch && !bPortrait && FVector::DistSquared(Eye,Mate->Spot)>Leave*Leave);
        }
    }
    TreadCrews(MoveTemp(Feet));
}

#if WITH_DEV_AUTOMATION_TESTS
// Winding, clearance and the sides of a material only exist in Unreal, so node cannot see them.
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawCrewTest,"Clawtillery.Stage.TeamMarks",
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

    FHull Hull;
    Wrap(Skin.ProcVertexBuffer,Skin.ProcIndexBuffer,Hull);
    TestTrue(TEXT("The hull keeps the triangles of the skin"),Hull.I.Num()>=Skin.ProcIndexBuffer.Num()*9/10);
    TestTrue(TEXT("The hull shares its corners"),Hull.P.Num()*4<Skin.ProcVertexBuffer.Num());
    int32 Forward=0;
    for (int32 J=0;J+2<Hull.I.Num();J+=3)
    {
        const FVector A=Hull.P[Hull.I[J]],B=Hull.P[Hull.I[J+1]],D=Hull.P[Hull.I[J+2]];
        if ((FVector::CrossProduct(D-A,B-A)|(A+B+D))>=0.) ++Forward;
    }
    TestEqual(TEXT("Hull triangles that would hide the cat"),Forward,0);
    const FBox Off=Skin.SectionLocalBox.ShiftBy(FVector(5.,-3.,2.)),Grown=Off.TransformBy(Swell(Off,2.));
    TestTrue(TEXT("The hull grows evenly around its own centre"),Grown.GetCenter().Equals(Off.GetCenter(),.001)
        && Grown.GetExtent().Equals(Off.GetExtent()+FVector(2.),.001));
    TestTrue(TEXT("The edge keeps its share of the picture"),FMath::IsNearlyEqual(Width(1000.,.89)/Width(500.,.89),2.,.001)
        && Width(1.,.89)==EdgeLeast && Width(1.e6,.89)==EdgeMost);

    // The hull grows by the same width everywhere, never turns over and leaves out loose whiskers.
    Loosen(Hull,EdgeMost+PileMost);
    TArray<FClawHem> Hem;
    TArray<FVector> Moved;
    Line(Hull,8u,Skin.ProcVertexBuffer,Hem);
    Spread(Hem,2.,0.,false,Moved);
    int32 Uneven=0,Folded=0;
    for (int32 J=0;J<Moved.Num();++J) if (!FMath::IsNearlyEqual(FVector::Dist(Moved[J],Hull.P[J]),2.,.001)) ++Uneven;
    for (int32 J=0;J+2<Hull.I.Num();J+=3) if (Hull.Folds(J)) ++Folded;
    TestEqual(TEXT("Hull corners with another width"),Uneven,0);
    TestEqual(TEXT("Hull triangles that turn over"),Folded,0);
    Line(Hull,8u|16u,Skin.ProcVertexBuffer,Hem);
    Spread(Hem,2.,0.,true,Moved);
    double Furry=0.;
    for (int32 J=0;J<Moved.Num();++J) Furry=FMath::Max(Furry,FVector::Dist(Moved[J],Hull.P[J]));
    TestTrue(TEXT("The hull clears the coat within its limit"),Furry>2.3 && Furry<=2.+PileMost+.001);
    TArray<FProcMeshVertex> Bristly=Skin.ProcVertexBuffer;
    TArray<uint32> Order=Skin.ProcIndexBuffer;
    for (const FVector& Place:{FVector(30.,0.,0.),FVector(45.,0.,.1),FVector(45.,0.,0.)})
    {
        FProcMeshVertex Vertex;
        Vertex.Position=Place;
        Order.Add(static_cast<uint32>(Bristly.Add(Vertex)));
    }
    FHull Shaved;
    Wrap(Bristly,Order,Shaved);
    TestTrue(TEXT("A whisker gets no hull"),Shaved.I.Num()==Hull.I.Num() && Shaved.Box.Max.X<23.);
    const FVector Lens(-300.,40.,90.),Spot(12.,-6.,9.);
    const FVector Behind=Recede(FTransform::Identity,Lens,Lens.Size()).TransformPosition(Spot);
    TestTrue(TEXT("The hull recedes along the line of sight"),FVector::CrossProduct((Behind-Lens).GetSafeNormal(),(Spot-Lens).GetSafeNormal()).Size()<1.e-6
        && FVector::Dist(Behind,Lens)>FVector::Dist(Spot,Lens)+.9*Tuck);

    // The mark needs ground data, follows a slope and leaves out what would hang over an edge.
    const TSharedRef<FJsonObject> Walker=MakeShared<FJsonObject>();
    FMate Standing;
    Standing.Spot=FVector(0.,0.,30.);
    TestFalse(TEXT("No mark without ground data"),Footing(*Walker,Standing));
    TArray<TSharedPtr<FJsonValue>> Heights;
    for (int32 K=0;K<9;++K) Heights.Add(MakeShared<FJsonValueNumber>(5.));
    Heights[3]=MakeShared<FJsonValueNull>();
    Walker->SetArrayField(TEXT("ground"),Heights);
    TestTrue(TEXT("Heights arrive in Unreal units"),Footing(*Walker,Standing) && Standing.Ground[0]==10. && Standing.Ground[3]==Void);
    Standing.Spot.Z=10.+FootDrop+1.;
    TestFalse(TEXT("No mark far below a cat"),Footing(*Walker,Standing));
    for (int32 Team=0;Team<4;++Team)
    {
        FClawFoot Foot;
        Foot.Spot=FVector(100.,50.,40.);
        Foot.Team=Team;
        Foot.Turn=.4;
        Foot.Band=BandMost;
        Foot.Ground[0]=10.;
        for (int32 K=0;K<8;++K) Foot.Ground[1+K]=10.+.3*FootReach*FMath::Cos(.25*UE_DOUBLE_PI*K);
        FSheet Cloth,Symbol,Less,Fewer;
        Imprint(Foot,Cloth,Symbol);
        int32 Astray=0,Turned=0;
        for (const FSheet* Sheet:{&Cloth,&Symbol}) for (int32 J=0;J+2<Sheet->P.Num();J+=3)
        {
            const FVector& A=Sheet->P[J];
            if (FVector::CrossProduct(Sheet->P[J+2]-A,Sheet->P[J+1]-A).Z<=0.) ++Turned;
            const double Air=A.Z-10.-.3*(A.X-Foot.Spot.X);
            if (Air<=0. || Air>2.*FootLift || FVector::Dist2D(A,Foot.Spot)>FootReach) ++Astray;
        }
        TestEqual(TEXT("Mark triangles facing the ground"),Turned,0);
        TestEqual(TEXT("Mark points away from the ground"),Astray,0);
        TestTrue(TEXT("A mark stays below 160 triangles"),!Symbol.P.IsEmpty() && (Cloth.I.Num()+Symbol.I.Num())/3<=160);
        Foot.Ground[1]=Void;
        Imprint(Foot,Less,Fewer);
        TestTrue(TEXT("A mark ends at an edge"),Fewer.P.Num()>0 && Fewer.P.Num()<Symbol.P.Num());
    }

    // How far each symbol reaches in eight directions, as seen from the front of the chest.
    double Outline[4][8]={};
    for (int32 Team=0;Team<4;++Team)
    {
        FSheet Cloth,Symbol;
        Embroider(Team,Skin.ProcVertexBuffer,Cloth,Symbol);
        TestTrue(TEXT("Three badges stay below 400 triangles"),(Cloth.I.Num()+Symbol.I.Num())/3<=400);
        int32 Turned=0,Sunk=0,High=0;
        for (const FSheet* Sheet:{&Cloth,&Symbol}) for (int32 J=0;J+2<Sheet->P.Num();J+=3)
        {
            const FVector& A=Sheet->P[J];
            if ((FVector::CrossProduct(Sheet->P[J+2]-A,Sheet->P[J+1]-A)|Sheet->N[J])<=0.) ++Turned;
        }
        for (const FVector& Place:Symbol.P) if ((Place/Radii).SizeSquared()<=1.) ++Sunk;
        // The skull ends 30 units above the joint. No badge may be the first thing over a wall.
        for (const FVector& Place:Cloth.P) if (Place.Z>20.) ++High;
        TestEqual(TEXT("Badge triangles facing the coat"),Turned,0);
        TestEqual(TEXT("Symbol points inside the torso"),Sunk,0);
        TestEqual(TEXT("Badge points near the height of the skull"),High,0);
        const int32 First=Symbol.P.Num()*2/3;
        const FVector Heart=Symbol.P[First],Out=Symbol.N[First];
        const FVector Up=(FVector::UpVector-Out*Out.Z).GetSafeNormal(),Side=FVector::CrossProduct(Up,Out);
        for (int32 K=0;K<8;++K)
        {
            const FVector Way=Side*FMath::Cos(.25*UE_DOUBLE_PI*K)+Up*FMath::Sin(.25*UE_DOUBLE_PI*K);
            for (int32 J=First;J<Symbol.P.Num();++J) Outline[Team][K]=FMath::Max(Outline[Team][K],((Symbol.P[J]-Heart)|Way)/Seats()[2].Size);
        }
    }
    for (int32 One=0;One<4;++One) for (int32 Two=One+1;Two<4;++Two)
    {
        double Most=0.;
        for (int32 K=0;K<8;++K) Most=FMath::Max(Most,FMath::Abs(Outline[One][K]-Outline[Two][K]));
        TestTrue(FString::Printf(TEXT("Symbols %d and %d differ in shape"),One,Two),Most>.12);
    }

    // A tuft below the badge lifts it, one beside it does not.
    const FSeat& Seat=Seats()[0];
    const FVector Below=Seat.Home-Seat.Normal*(Seat.Home|Seat.Normal);
    TArray<FProcMeshVertex> Fluffy=Skin.ProcVertexBuffer;
    Fluffy.AddDefaulted();
    Fluffy.Last().Position=Below+Seat.Normal*20.5+FVector::CrossProduct(Seat.Normal,FVector::UpVector).GetSafeNormal()*(3.*Seat.Size);
    TestTrue(TEXT("Fur beside the badge does not move it"),FMath::IsNearlyEqual(Rest(Seat,Fluffy),Seat.Floor,.001));
    Fluffy.Last().Position=Below+Seat.Normal*20.5;
    TestTrue(TEXT("Fur below the badge lifts it"),FMath::IsNearlyEqual(Rest(Seat,Fluffy),20.5+Clear,.001));

    // Two cats, the second one close enough to be mistaken.
    FMate Mates[2];
    Mates[0].Id=7;Mates[0].Team=0;
    Mates[1].Id=8;Mates[1].Team=1;Mates[1].Spot=FVector(10.,0.,0.);
    FClawSlot Slot;
    Slot.Flags=8u|16u;
    Slot.Goal=FTransform(FVector(4.,0.,0.));
    TestTrue(TEXT("An ambiguous part stays unmarked"),Enlist(Slot,Skin,Mates)==nullptr);
    Mates[1].Spot=FVector(100.,0.,0.);
    TestTrue(TEXT("A clear part joins its cat"),Enlist(Slot,Skin,Mates)==&Mates[0] && Slot.Duty==Torso);
    Mates[1].Spot=FVector(5.,0.,0.);
    TestTrue(TEXT("A scuffle does not swap teams"),Enlist(Slot,Skin,Mates)==&Mates[0]);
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

    TestNotNull(TEXT("The crew edge drops the front of the reversed shell"),
        RimBase(LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/Claw/M_CrewRim.M_CrewRim")),nullptr));
    return true;
}
#endif
