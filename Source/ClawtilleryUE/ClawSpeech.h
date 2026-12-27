#pragma once
#include "ClawLines.h"

// The imported timing track is in the original Ogg clock. SourceMs maps each
// centre of the output PCM analysis windows back through the tavern resampler.
namespace ClawSpeech
{
    struct FPoint { float Ms; int32 Pose; int32 Into; };
    inline bool Shape(TArray<FClawFace>& Track,const FString& Score,const TArray<float>& SourceMs)
    {
        if (Score.IsEmpty() || (Score.Len()&1) || Score.Len()>2048 || Track.IsEmpty()) return false;
        static const FString Alphabet=TEXT("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_");
        static constexpr float Mouth[][4]={
            {0,0,0,0},{0,0,0,1},{0,0,0,1},{.095f,.37f,.03f,.62f},{.105f,.67f,.02f,.23f},
            {.19f,.07f,.53f,.13f},{.195f,.30f,.03f,.14f},{.315f,.27f,.055f,.05f},{.28f,.14f,.065f,.09f},
            {.90f,.22f,0,0},{.51f,.69f,0,0},{.275f,.92f,0,0},{.64f,0,.78f,0},{.34f,0,.99f,.025f},
            {.38f,.12f,.76f,.01f},{.424f,.145f,.12f,0},{},{},{},{},{},
            {.21f,0,.96f,.04f},{.265f,.1f,.38f,.06f},{.38f,.09f,.07f,0}
        };
        static constexpr int32 Glide[][2]={{9,11},{9,13},{12,11},{12,13},{10,11}};
        TArray<FPoint> Points,Keys;
        float Ms=0.f;
        for (int32 I=0;I<Score.Len();I+=2)
        {
            int32 Hi=0,Lo=0;
            if (!Alphabet.FindChar(Score[I],Hi) || !Alphabet.FindChar(Score[I+1],Lo) || (Hi>>1)>=24) return false;
            Ms+=float(((Hi&1)*64+Lo)*5);
            const int32 Id=Hi>>1;
            if (!Id) continue;
            const bool bGlide=Id>=16 && Id<=20;
            Points.Add(FPoint{Ms,bGlide?Glide[Id-16][0]:Id,bGlide?Glide[Id-16][1]:0});
        }
        if (Points.IsEmpty()) return false;
        const float Duration=SourceMs.IsEmpty()?Track.Num()*10.f:SourceMs.Last()+5.f;
        for (int32 I=0;I<Points.Num();++I)
        {
            const FPoint& P=Points[I];
            Keys.Add(P);
            const bool bNext=Points.IsValidIndex(I+1);
            const float Gap=(bNext?Points[I+1].Ms:Duration)-P.Ms;
            if (P.Into && Gap>=76.f && (!bNext || Points[I+1].Pose!=P.Into))
                Keys.Add(FPoint{P.Ms+FMath::Min(96.f,Gap*.61f),P.Into,0});
        }
        auto Ramp=[](float X){const float V=FMath::Clamp(X,0.f,1.f);return V*V*(3.f-2.f*V);};
        int32 J=0;
        for (int32 I=0;I<Track.Num();++I)
        {
            const float At=SourceMs.IsValidIndex(I)?SourceMs[I]:I*10.f+5.f;
            while (Keys.IsValidIndex(J+1) && Keys[J+1].Ms<=At) ++J;
            const FPoint& A=Keys[J];
            const FPoint& B=Keys.IsValidIndex(J+1)?Keys[J+1]:A;
            const float Dt=B.Ms-A.Ms;
            const float Distance=FMath::Min(FMath::Abs(At-A.Ms),FMath::Abs(At-B.Ms));
            const float Blend=FMath::Clamp((202.f-Distance)/62.f,0.f,1.f);
            if (Blend<=0.f) continue;
            const float Left=A.Ms+(A.Pose<=2?FMath::Min(19.f,Dt*((J==0 && A.Ms<15.f)?.61f:.35f)):FMath::Min(14.f,Dt*.13f));
            const float Right=B.Ms-(B.Pose<=2?FMath::Min(23.f,Dt*.4f):FMath::Min(14.f,Dt*.11f));
            const float V=Ramp((At-Left)/FMath::Max(1.f,Right-Left));
            const float Seal=(A.Pose<=2?1.f-V:0.f)+(B.Pose<=2?V:0.f);
            auto& Face=Track[I];
            const float Energy=Face.Value[FClawFace::Loud];
            const float Gate=Ramp(Energy/.19f);
            const float Scales[]={Gate*(.67f+.33f*Energy),Gate,Gate,FMath::Max(Gate,Seal)};
            for (int32 K=0;K<4;++K)
            {
                const float Desired=FMath::Lerp(Mouth[A.Pose][K],Mouth[B.Pose][K],V)*Scales[K];
                Face.Value[K]=FMath::Lerp(Face.Value[K],Desired,Blend);
            }
            if (Seal>.92f) Face.Value[FClawFace::Open]=0.f;
        }
        return true;
    }

    inline bool Test()
    {
        TArray<FClawFace> Track;
        Track.SetNum(32);
        for (auto& F:Track) F.Value[FClawFace::Loud]=1.f;
        // Closed M, open A, rounded U. 100 ms between phonemes.
        if (!Shape(Track,TEXT("CASUaU"),{}) || Track[0].Value[FClawFace::Open]!=0.f ||
            Track[0].Value[FClawFace::Press]<.9f || Track[10].Value[FClawFace::Open]<.8f ||
            Track[20].Value[FClawFace::Round]<.9f) return false;
        return !Shape(Track,TEXT("??"),{});
    }
}
