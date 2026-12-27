#pragma once

#include "CoreMinimal.h"

/** Tipsy tavern voice for decoded 24 kHz mono PCM16-LE. Run once per utterance, before analysis and playback. */
namespace ClawTavern
{
	inline constexpr int32 SampleRate = 24000;
	inline constexpr int32 MaxInputSamples = SampleRate * 15;

	/** Reads one sample; out-of-range indices hold the nearest edge sample. */
	inline float ReadSample(const uint8* Bytes, int32 Index, int32 LastIndex)
	{
		const int32 Offset = FMath::Clamp(Index, 0, LastIndex) * 2;
		const uint32 Bits = static_cast<uint32>(Bytes[Offset]) | (static_cast<uint32>(Bytes[Offset + 1]) << 8);
		return static_cast<float>(static_cast<int16>(static_cast<uint16>(Bits)));
	}

	/** Rounds, saturates and stores one sample. */
	inline void WriteSample(uint8* Bytes, int32 Index, float Value)
	{
		const uint32 Bits = static_cast<uint32>(FMath::Clamp(FMath::RoundToInt32(Value), -32768, 32767));
		Bytes[Index * 2] = static_cast<uint8>(Bits & 0xFFu);
		Bytes[Index * 2 + 1] = static_cast<uint8>((Bits >> 8) & 0xFFu);
	}

	/**
	 * Strength 0..1 sets the slur depth. Tone: 0 standard, 1 squeaky, 2 gravel, 3 royal.
	 * Pass a non-zero Tone only for character packs that share a single performer.
	 * Strength 0 with Tone 0 leaves Pcm untouched; otherwise a dangling odd byte is dropped
	 * and input beyond 15 s is cut with a short fade.
	 */
	inline void Perform(TArray<uint8>& Pcm, float Strength, int32 Tone, TArray<float>* SourceMs=nullptr)
	{
		const double Amount = FMath::IsFinite(Strength) ? static_cast<double>(FMath::Clamp(Strength, 0.0f, 1.0f)) : 0.0;
		const int32 ToneIndex = FMath::Clamp(Tone, 0, 3);
		if (Amount <= 0.0 && ToneIndex == 0)
		{
			return;
		}
		const int32 InCount = FMath::Min(Pcm.Num() / 2, MaxInputSamples);
		if (InCount == 0)
		{
			Pcm.Reset();
			return;
		}

		constexpr double ToneSpeeds[4] = { 1.0, 1.06, 0.95, 1.02 };
		const double Speed = (1.0 - 0.078 * Amount) * ToneSpeeds[ToneIndex];
		const int32 OutCount = FMath::Max(1, FMath::RoundToInt32(static_cast<double>(InCount) / Speed));
		const int32 LastIn = InCount - 1;
		const int32 LastOut = OutCount - 1;
		const bool bTruncated = Pcm.Num() / 2 > InCount;

		// Drift, sway and syllable wobble. Whole cycles per utterance integrate to zero, so the mean speed
		// is exact. Depths sum to 0.0422, about 75 cents when all three peaks align.
		constexpr double TwoPi = 6.283185307179586;
		constexpr double Rates[3] = { 0.45, 1.3, 3.1 };
		constexpr double Depths[3] = { 0.018, 0.0142, 0.010 };
		double Omega[3] = {};
		double Phase[3] = {};
		double Gain[3] = {};
		for (int32 K = 0; K < 3; ++K)
		{
			const int32 Cycles = FMath::RoundToInt32(Rates[K] * static_cast<double>(OutCount) / SampleRate);
			Omega[K] = TwoPi * Cycles;
			Phase[K] = TwoPi * FMath::Frac(0.6180339887 * (InCount % 1021) * (K + 1));
			Gain[K] = Cycles > 0 ? Amount * Depths[K] / Omega[K] : 0.0;
		}
		const double InvLastOut = 1.0 / FMath::Max(1, LastOut);
		const auto SourcePosition = [&](int32 OutIndex) -> double
		{
			const double U = OutIndex * InvLastOut;
			double Warped = U;
			for (int32 K = 0; K < 3; ++K)
			{
				Warped += Gain[K] * (FMath::Cos(Phase[K]) - FMath::Cos(Phase[K] + Omega[K] * U));
			}
			return Warped * LastIn;
		};

		if (SourceMs)
		{
			SourceMs->Reset();
			for (int32 I=0;I<OutCount;I+=240)
				SourceMs->Add(float(SourcePosition(FMath::Min(I+120,LastOut))/24.0));
		}
		TArray<uint8> Output;
		Output.SetNumUninitialized(OutCount * 2);
		const uint8* Src = Pcm.GetData();
		uint8* Dst = Output.GetData();
		constexpr int32 BlockSize = 64; // Trig runs once per block; position stays continuous across blocks.
		double BlockPosition = 0.0;
		for (int32 Start = 0; Start < OutCount; Start += BlockSize)
		{
			const int32 End = FMath::Min(Start + BlockSize, OutCount);
			const double NextPosition = SourcePosition(End);
			const double Increment = (NextPosition - BlockPosition) / (End - Start);
			for (int32 I = Start; I < End; ++I)
			{
				const double Position = BlockPosition + Increment * (I - Start);
				const int32 Index = static_cast<int32>(Position);
				const float T = static_cast<float>(Position - Index);
				const float A = ReadSample(Src, Index - 1, LastIn);
				const float B = ReadSample(Src, Index, LastIn);
				const float C = ReadSample(Src, Index + 1, LastIn);
				const float D = ReadSample(Src, Index + 2, LastIn);
				const float Cubic = 2.0f * A - 5.0f * B + 4.0f * C - D + T * (3.0f * (B - C) + D - A);
				const float Fade = bTruncated ? FMath::Min(1.0f, static_cast<float>(LastOut - I) / 240.0f) : 1.0f;
				WriteSample(Dst, I, Fade * (B + 0.5f * T * (C - A + T * Cubic)));
			}
			BlockPosition = NextPosition;
		}
		Pcm = MoveTemp(Output);
	}

	/** Checks identity, determinism, duration, peak and slope bounds, and edge sizes. */
	inline bool SelfTest()
	{
		TArray<uint8> Source;
		Source.SetNumZeroed(SampleRate * 2 + 1); // One second of 220 Hz plus a dangling byte.
		for (int32 I = 0; I < SampleRate; ++I)
		{
			WriteSample(Source.GetData(), I, 12000.0f * FMath::Sin(0.0575958653f * static_cast<float>(I)));
		}
		TArray<uint8> Work = Source;
		Perform(Work, 0.0f, 0);
		bool bOk = Work == Source;

		constexpr int32 Expected[4] = { 26030, 24557, 27400, 25520 };
		for (int32 Tone = 0; Tone < 4; ++Tone)
		{
			Work = Source;
			Perform(Work, 1.0f, Tone);
			TArray<uint8> Again = Source;
			Perform(Again, 1.0f, Tone);
			const int32 Count = Work.Num() / 2;
			bOk = bOk && Work == Again && Work.Num() % 2 == 0 && FMath::Abs(Count - Expected[Tone]) <= 1;
			float Previous = 0.0f;
			for (int32 I = 0; I < Count; ++I)
			{
				const float Value = ReadSample(Work.GetData(), I, Count - 1);
				bOk = bOk && FMath::Abs(Value) <= 12100.0f && FMath::Abs(Value - Previous) <= 800.0f;
				Previous = Value;
			}
		}
		for (int32 Bytes = 0; Bytes < 10; ++Bytes)
		{
			Work.Init(0x7F, Bytes);
			Perform(Work, 1.0f, 2);
			bOk = bOk && Work.Num() % 2 == 0 && FMath::Abs(Work.Num() / 2 - Bytes / 2) <= 1 && (Bytes < 2 || Work.Num() > 0);
		}
		Work.Init(0, (MaxInputSamples + 100) * 2);
		Perform(Work, 1.0f, 2);
		return bOk && FMath::Abs(Work.Num() / 2 - 411006) <= 1;
	}
}
