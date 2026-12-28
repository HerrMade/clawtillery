#include "ClawGameMode.h"
#include "ClawStage.h"
#include "Async/Async.h"
#include "Misc/Paths.h"
#include "Misc/ScopeExit.h"
#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#endif

#include "Dom/JsonValue.h"
#include "Framework/Application/SlateApplication.h"
#include "HAL/PlatformApplicationMisc.h"
#include "HAL/PlatformTime.h"
#include "InputCoreTypes.h"
#include "Kismet/KismetSystemLibrary.h"

namespace ClawLobbyUi
{
	// Only the explicit host action writes to the clipboard. Set privacy flags
	// before the text, and never report success when the clipboard is locked.
	static bool CopyInvitation(const FString& Code)
	{
#if PLATFORM_WINDOWS
		const HWND Owner = ::GetActiveWindow();
		const UINT History = ::RegisterClipboardFormatW(L"CanIncludeInClipboardHistory");
		const UINT Cloud = ::RegisterClipboardFormatW(L"CanUploadToCloudClipboard");
		if (!Owner || !History || !Cloud || !::OpenClipboard(Owner)) return false;
		ON_SCOPE_EXIT { ::CloseClipboard(); };
		auto Put = [](UINT Format, const void* Data, SIZE_T Bytes)
		{
			HGLOBAL Storage = ::GlobalAlloc(GMEM_MOVEABLE, Bytes);
			if (!Storage) return false;
			void* Target = ::GlobalLock(Storage);
			if (Target)
			{
				FMemory::Memcpy(Target,Data,Bytes);
				::GlobalUnlock(Storage);
				if (::SetClipboardData(Format,Storage)) return true;
			}
			::GlobalFree(Storage);
			return false;
		};
		const uint32 No = 0;
		return ::EmptyClipboard() && Put(History,&No,sizeof(No)) && Put(Cloud,&No,sizeof(No))
			&& Put(CF_UNICODETEXT,*Code,(Code.Len()+1)*sizeof(TCHAR));
#else
		FPlatformApplicationMisc::ClipboardCopy(*Code);
		FString Value;
		FPlatformApplicationMisc::ClipboardPaste(Value);
		return Value == Code;
#endif
	}

	constexpr int32 LongestCode = 360, LongestMessage = 160, LongestName = 40, MostSeats = 4;
	constexpr double PollSeconds = .05, FlashSeconds = 5.;

	static FLinearColor Srgb(uint8 R, uint8 G, uint8 B, float A = 1.f)
	{
		FLinearColor Result = FLinearColor::FromSRGBColor(FColor(R, G, B));
		Result.A = A;
		return Result;
	}

	static const FLinearColor Night = Srgb(4, 6, 16, .92f);
	static const FLinearColor Shade = Srgb(4, 6, 16, .72f);
	static const FLinearColor Solid = Srgb(9, 13, 30);
	static const FLinearColor Slot = Srgb(25, 36, 66);
	static const FLinearColor Gold = Srgb(242, 190, 84);
	static const FLinearColor Teal = Srgb(46, 205, 196);
	static const FLinearColor DeepTeal = Srgb(14, 84, 96);
	static const FLinearColor Cream = Srgb(255, 246, 220);
	static const FLinearColor Muted = Srgb(154, 168, 194);
	static const FLinearColor Alarm = Srgb(255, 84, 84);

	static FString CatsText(int32 PerTeam)
	{
		return PerTeam == 1 ? FString(TEXT("1 Katze pro Team")) : FString::Printf(TEXT("%d Katzen pro Team"), PerTeam);
	}

	// Colour and name of a seat are fixed, see SEATS in runtime/Room.cjs.
	static const FLinearColor SeatTint[MostSeats] = {Srgb(237, 69, 64), Srgb(64, 133, 242), Srgb(77, 204, 107), Srgb(250, 204, 64)};
	static const TCHAR* const SeatColour[MostSeats] = {TEXT("Rot"), TEXT("Blau"), TEXT("Gr\u00FCn"), TEXT("Gelb")};

	// Deadlines in seconds: JOIN, SETUP and REJOIN in runtime/Room.cjs. The first two only count until the room reports its own.
	constexpr int32 JoinLimit = 45, OpenLimit = 120, RejoinLimit = 45;

	// What the room reports has no clock and no history, so the screen keeps its own short memory.
	// There is one local player per process. Every new room starts with an empty memory.
	struct FRoomMemo
	{
		FClawNet::EState State = FClawNet::Off;
		double At = 0.;
		bool bCut = false;
		bool bCopied = false;
		// "Die Zeche": the switch of the host in the lobby, afterwards whether it applies to this match.
		bool bTavernBill = false, bTidePoints = false;
		bool bTideByMap = false; // the host left the last tide to the map
		FString Gone[MostSeats]; // last player of a seat that has become free
		int32 TrimAsk = 0; // seats the host still has to confirm for a smaller room, 0 without the question
	};
	static FRoomMemo Memo;

	// A guest without a line keeps its last room data. Only the message tells the difference.
	static bool LineCut(const FClawNet& Now)
	{
		return !Now.bHost && Now.Message.StartsWith(TEXT("Verbindung unterbrochen"), ESearchCase::CaseSensitive);
	}

	static void Observe(const FClawNet& Now)
	{
		const bool bCut = LineCut(Now);
		if (Memo.At > 0. && Memo.State == Now.State && Memo.bCut == bCut) { return; }
		Memo.State = Now.State;
		Memo.bCut = bCut;
		Memo.At = FPlatformTime::Seconds();
	}

	static int32 Elapsed()
	{
		return Memo.At > 0. ? FMath::Max(0, static_cast<int32>(FPlatformTime::Seconds() - Memo.At)) : 0;
	}

	static bool IsTaken(const FClawNet& Now, int32 Id)
	{
		return Now.Names.IsValidIndex(Id) && !Now.Names[Id].IsEmpty();
	}

	static int32 FreeSeats(const FClawNet& Now)
	{
		int32 Count = 0;
		for (int32 i = 0; i < FMath::Clamp(Now.Players, 0, MostSeats); ++i) { Count += IsTaken(Now, i) ? 0 : 1; }
		return Count;
	}

	// Between two matches every seat can be taken while a consent is still missing.
	static bool MissesConsent(const FClawNet& Now)
	{
		return Now.Message.StartsWith(TEXT("Warte auf die Zusage"), ESearchCase::CaseSensitive);
	}

	// Why the host cannot start yet. A full room never claims to have free seats.
	static FString StartLock(const FClawNet& Now)
	{
		const int32 Free = FreeSeats(Now);
		if (Free > 0) { return FString::Printf(TEXT("Noch %d frei. Der Start geht erst mit vollem Raum."), Free); }
		return MissesConsent(Now) ? FString(TEXT("Es fehlt noch die Zusage deiner Mitspieler."))
			: FString(TEXT("Ein Mitspieler antwortet gerade nicht. Der Start geht erst danach."));
	}

	// The own Funnel check only proves the setup of this computer. The first guest proves that the invitation works.
	static FString HostLink(const FClawNet& Now)
	{
		if (Now.Link == TEXT("shared")) { return TEXT("Freigabe gestartet"); }
		if (Now.Link == TEXT("lost")) { return TEXT("Verbindung verloren"); }
		if (Now.Link != TEXT("guest")) { return TEXT("Raum offen"); }
		const int32 Guests = FMath::Clamp(Now.Players, 0, MostSeats) - FreeSeats(Now) - 1;
		return Guests > 1 ? FString::Printf(TEXT("%d Gäste verbunden"), Guests) : FString(TEXT("Erster Gast verbunden"));
	}

	// The room names only the first player it waits for, so nothing is claimed about the others.
	static bool IsAwaited(const FClawNet& Now, int32 Id)
	{
		return IsTaken(Now, Id) && Now.Message.StartsWith(FString::Printf(TEXT("Warte auf %s \u2026"), *Now.Names[Id]));
	}

	static FString SeatNews(const TArray<FString>& Earlier, const FClawNet& Now)
	{
		if (Now.Names.Num() < Earlier.Num() && Now.Seat >= 0 && Now.Seat < MostSeats)
		{
			// A smaller room moves whole teams to other seats. Nobody has arrived or left.
			for (FString& Name : Memo.Gone) { Name.Empty(); }
			return FString::Printf(TEXT("Der Raum hat jetzt %d Plätze. Du hast Platz %d · %s."), Now.Names.Num(), Now.Seat + 1, SeatColour[Now.Seat]);
		}
		FString Arrived, Lost;
		const int32 Count = FMath::Min(FMath::Min(Earlier.Num(), Now.Names.Num()), MostSeats), Free = FreeSeats(Now);
		for (int32 i = 0; i < Count; ++i)
		{
			const bool bWas = !Earlier[i].IsEmpty(), bIs = IsTaken(Now, i);
			if (bIs) { Memo.Gone[i].Empty(); }
			if (bWas == bIs || i == Now.Seat) { continue; }
			if (bIs) { Arrived = Now.Names[i]; }
			else { Lost = Memo.Gone[i] = Earlier[i]; }
		}
		if (!Lost.IsEmpty()) { return FString::Printf(TEXT("%s ist nicht mehr verbunden. Noch %d frei."), *Lost, Free); }
		if (Arrived.IsEmpty()) { return FString(); }
		return Free > 0 ? FString::Printf(TEXT("%s ist da. Noch %d frei."), *Arrived, Free)
			: FString::Printf(TEXT("%s ist da. Alle Pl\u00E4tze sind besetzt."), *Arrived);
	}

	struct FAdvice
	{
		const TCHAR* Answer;
		const TCHAR* Step;
	};

	// Adds the next step to a known answer of runtime/Room.cjs. Any other text stays as it is.
	static FString WithAdvice(const FString& Text, bool bStarted)
	{
		static const FAdvice Known[] = {
			{TEXT("Der Raum ist bereits voll."), TEXT("Bitte den Gastgeber um einen freien Platz oder einen neuen Raum.")},
			{TEXT("Die Einladung ist ung\u00FCltig oder abgelaufen."), TEXT("Kopiere den aktuellen Code vom Gastgeber und dr\u00FCcke F8.")},
			{TEXT("Die Partie l\u00E4uft bereits."), TEXT("Beitreten kannst du erst, wenn der Gastgeber einen neuen Raum \u00F6ffnet.")},
			{TEXT("Die Spielversionen passen nicht zusammen."), TEXT("Gastgeber und G\u00E4ste brauchen dasselbe Spielpaket.")},
			{TEXT("Der Raum ist nicht erreichbar."), TEXT("Pr\u00FCfe dein Internet und ob der Raum noch offen ist, dann F8.")},
			{TEXT("DNS findet den Raum noch nicht. Bitte sp\u00E4ter erneut beitreten."), TEXT("Ist er beim Gastgeber noch offen, hilft F8 mit demselben Code.")},
			{TEXT("Schutz nicht best\u00E4tigt. Bitte Shields Up in Tailscale pr\u00FCfen."), TEXT("Clawtillery pr\u00FCft ihn bei jedem Spielstart erneut.")},
			{TEXT("Der Gastgeber hat das Spiel beendet."), TEXT("F\u00FCr einen neuen Raum brauchst du eine neue Einladung.")},
			{TEXT("Ein Mitspieler hat die Partie verlassen."), TEXT("Sie ist damit f\u00FCr alle beendet.")},
			{TEXT(" hat das Spiel verlassen."), TEXT("Die Partie ist damit f\u00FCr alle beendet.")},
			{TEXT(" ist nicht zur\u00FCckgekehrt."), TEXT("Mit F7 kannst du einen neuen Raum \u00F6ffnen.")},
			{TEXT("Die Lobby war zu lange offen und wurde geschlossen."), TEXT("Mit F7 kannst du einen neuen Raum \u00F6ffnen.")}
		};
		for (const FAdvice& Entry : Known)
		{
			if (Text.EndsWith(Entry.Answer, ESearchCase::CaseSensitive)) { return Text + TEXT(" ") + Entry.Step; }
		}
		if (Text == TEXT("Die Verbindung zum Gastgeber ist abgebrochen."))
		{
			return Text + (bStarted ? TEXT(" Eine laufende Partie l\u00E4sst sich danach nicht fortsetzen.")
				: TEXT(" Ist der Raum noch offen, hilft F8 mit demselben Code."));
		}
		return Text;
	}

	enum class EClip : uint8 { Good, Blank, Missing, Broken, Several };

	// Same shape as address() in runtime/Room.cjs. The host still decides whether the key is right.
	static bool IsWhole(const FString& Code)
	{
		int32 Dot = INDEX_NONE;
		if (Code.Len() > LongestCode || !Code.FindLastChar(TEXT('.'), Dot)) { return false; }
		const int32 KeyLen = Code.Len() - Dot - 1;
		if (KeyLen < 22 || KeyLen > 86 || !Code.Left(Dot).EndsWith(TEXT(".ts.net"), ESearchCase::CaseSensitive)) { return false; }
		// The pipe carries ASCII only.
		for (const TCHAR Letter : Code)
		{
			if (Letter <= TEXT(' ') || Letter > TEXT('~')) { return false; }
		}
		return true;
	}

	// Players often copy the whole chat message. Exactly one invitation in it is accepted.
	static EClip FindInvitation(const FString& Clip, FString& OutCode)
	{
		constexpr int32 LongestClip = 4096;
		OutCode.Empty();
		if (Clip.Len() > LongestClip) { return EClip::Missing; }
		TArray<FString> Words;
		Clip.ParseIntoArrayWS(Words);
		if (Words.IsEmpty()) { return EClip::Blank; }
		for (const FString& Word : Words)
		{
			if (!Word.StartsWith(TEXT("CLAW1."), ESearchCase::CaseSensitive) || Word.Equals(OutCode, ESearchCase::CaseSensitive)) { continue; }
			if (!OutCode.IsEmpty())
			{
				OutCode.Empty();
				return EClip::Several;
			}
			OutCode = Word;
		}
		if (OutCode.IsEmpty()) { return EClip::Missing; }
		if (IsWhole(OutCode)) { return EClip::Good; }
		OutCode.Empty();
		return EClip::Broken;
	}

	static FClawRematch RematchOf(const AHUD& Screen)
	{
		const AClawController* Own = Cast<AClawController>(Screen.GetOwningPlayerController());
		return Own ? Own->GetRematch() : FClawRematch();
	}

	// A new step rests briefly before it takes a key, so a double press never confirms the next one.
	constexpr double UpdateRest = .4, UpdateQuitDelay = 1.2, LeaveLimit = 5.;

	// Shape of a release: 20261226-091222. Anything else never reaches the screen.
	static bool IsRelease(const FString& Id)
	{
		if (Id.Len() != 15 || Id[8] != TEXT('-')) { return false; }
		for (int32 i = 0; i < 15; ++i)
		{
			if (i != 8 && (Id[i] < TEXT('0') || Id[i] > TEXT('9'))) { return false; }
		}
		const auto Part = [&Id](int32 At) { return (Id[At] - TEXT('0')) * 10 + (Id[At + 1] - TEXT('0')); };
		return Part(4) >= 1 && Part(4) <= 12 && Part(6) >= 1 && Part(6) <= 31 && Part(9) < 24 && Part(11) < 60 && Part(13) < 60;
	}

	static double ByteCount(const FJsonObject& Net, const TCHAR* Field)
	{
		double Value = 0.;
		return Net.TryGetNumberField(Field, Value) && FMath::IsFinite(Value) && Value > 0. && Value < 1.e12 ? Value : 0.;
	}

	static FString Megabytes(double Bytes)
	{
		const double Size = Bytes / (1024. * 1024.);
		if (Size >= 10. || Size <= 0.) { return FString::Printf(TEXT("%d MB"), FMath::RoundToInt32(Size)); }
		return Size < 1. ? FString(TEXT("unter 1 MB")) : FString::Printf(TEXT("%.1f MB"), Size).Replace(TEXT("."), TEXT(","));
	}

	static FString AboutMegabytes(double Bytes)
	{
		return Bytes < 1024. * 1024. ? Megabytes(Bytes) : TEXT("rund ") + Megabytes(Bytes);
	}
}

bool FClawUpdate::Read(const FJsonObject& Net, double Now)
{
	const TSharedPtr<FJsonValue> Field = Net.TryGetField(TEXT("update"));
	if (!Field.IsValid() || Field->IsNull())
	{
		*this = FClawUpdate();
		return true;
	}
	static const TCHAR* const Words[] = {TEXT("check"), TEXT("offer"), TEXT("loading"), TEXT("ready"), TEXT("restart")};
	static_assert(UE_ARRAY_COUNT(Words) == Restart, "One word per step");
	FString Word, Own, Other;
	EStep Next = None;
	if (Field->Type == EJson::String && Field->TryGetString(Word))
	{
		for (int32 i = 0; i < static_cast<int32>(Restart); ++i)
		{
			if (Word.Equals(Words[i], ESearchCase::CaseSensitive)) { Next = static_cast<EStep>(i + 1); }
		}
	}
	bool bHostSide = false;
	Net.TryGetBoolField(TEXT("host"), bHostSide);
	Net.TryGetStringField(TEXT("localRelease"), Own);
	Net.TryGetStringField(TEXT("targetRelease"), Other);
	if (!ClawLobbyUi::IsRelease(Own)) { Own.Empty(); }
	if (!ClawLobbyUi::IsRelease(Other)) { Other.Empty(); }

	const bool bSameRelease = Other == Target;
	// Only the request that was really sent, for this very release, allows the game to close.
	const bool bAgreed = Step == Ready && Ask == Sent && bSameRelease;
	if (Next == None || bHostSide || (Next != Check && Other.IsEmpty()) || (Next == Restart && !bAgreed))
	{
		*this = FClawUpdate();
		return false;
	}
	if (Next != Step || !bSameRelease)
	{
		// A request for the previous step is void, sent or not. The next one needs a new press.
		Ask = Idle;
		Since = Now;
	}
	Step = Next;
	Local = MoveTemp(Own);
	Target = MoveTemp(Other);
	Total = ClawLobbyUi::ByteCount(Net, TEXT("updateBytes"));
	Got = FMath::Min(ClawLobbyUi::ByteCount(Net, TEXT("receivedBytes")), Total);
	return true;
}

bool FClawUpdate::Press(const FClawUpdate& Shown, double Now)
{
	if ((Step != Offer && Step != Ready) || Ask != Idle) { return false; }
	if (Shown.Step != Step || Shown.Target != Target || Now - Since < ClawLobbyUi::UpdateRest) { return false; }
	Ask = Wanted;
	return true;
}

const TCHAR* FClawUpdate::TakeAsk()
{
	if (Ask != Wanted) { return nullptr; }
	Ask = Sent;
	return Step == Offer ? TEXT("download") : Step == Ready ? TEXT("install") : nullptr;
}

// F5 is the only key for a rematch. The host first keeps the room, when opening it or during the match,
// and calls everybody back from the result with another press. That way a press in the very moment the
// match ends never skips the result. A guest agrees in the lobby. Delete gives up a kept room behind the result.
void AClawController::TickRematch()
{
	const bool bLobby = Room.State == FClawNet::Lobby;
	if (Pressed(EKeys::Delete) && bHosting && Rematch.bOver && Rematch.bOpen && Rematch.bKept && !Rematch.bAsked) { NetWish = TEXT("drop"); }
	if (Pressed(EKeys::F5))
	{
		if (bLobby) { NetWish = Rematch.bAgree ? TEXT("agree") : nullptr; }
		else if (!bHosting || Room.State == FClawNet::Opening) { NetWish = nullptr; }
		else if (!Rematch.bOver) { NetWish = Rematch.bKept ? TEXT("drop") : TEXT("keep"); }
		else if (Rematch.bOpen && !Rematch.bAsked) { NetWish = Rematch.bKept ? TEXT("rematch") : TEXT("keep"); }
	}
	if (!bHosting || !bLobby || Rematch.Rounds < 1 || bNetStart) { return; }
	const int32 Step = int32(Pressed(EKeys::Right)) - int32(Pressed(EKeys::Left));
	if (Step == 0) { return; }
	Draft.Row = FClawSetup::Map;
	Draft.Change(Step);
	if (auto* HUD = Cast<AClawHUD>(GetHUD())) { HUD->Setup = Draft; }
}

// StartGame() for a room that lives on: process, cache folder and connection stay. The next match
// numbers its geometry from one again, so no part of the old scene may survive.
void AClawController::ReturnToLobby()
{
	if (Stage)
	{
		Stage->ResetStage();
		Stage->ForgetGlide();
	}
	if (auto* HUD = Cast<AClawHUD>(GetHUD()))
	{
		HUD->Frame.Reset();
		HUD->bArsenal = HUD->bOverview = false;
	}
	if (auto* Talker = FindComponentByClass<UClawLines>()) { Talker->Silence(); }
	Events.Reset();
	Held.Reset();
	Accumulator = 0.;
	bReady = bMenuOpen = bMapOpen = false;
	bNetStart = bNetControl = false;
	NetWish = nullptr;
	// An open question about leaving stays, so that its Enter never means something else.
}

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawLobbyFeedbackTest, "Clawtillery.Lobby.Feedback",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawLobbyFeedbackTest::RunTest(const FString& Parameters)
{
	using namespace ClawLobbyUi;
	const FString Host(TEXT("CLAW1.room.test.ts.net."));
	const FString First = Host + FString::ChrN(32, TEXT('a')), Second = Host + FString::ChrN(32, TEXT('b'));
	FString Code;
	TestTrue(TEXT("A plain invitation is found"), FindInvitation(First, Code) == EClip::Good && Code == First);
	TestTrue(TEXT("A chat message is searched"), FindInvitation(TEXT("Komm rein:\r\n") + First + TEXT("\r\nBis gleich"), Code) == EClip::Good && Code == First);
	TestTrue(TEXT("A repeated invitation counts once"), FindInvitation(First + TEXT(" ") + First, Code) == EClip::Good);
	TestTrue(TEXT("Two invitations are refused"), FindInvitation(First + TEXT(" ") + Second, Code) == EClip::Several && Code.IsEmpty());
	TestTrue(TEXT("A short key is refused"), FindInvitation(Host + TEXT("abc"), Code) == EClip::Broken && Code.IsEmpty());
	TestTrue(TEXT("Other hosts are refused"), FindInvitation(TEXT("CLAW1.example.com.") + FString::ChrN(32, TEXT('a')), Code) == EClip::Broken);
	TestTrue(TEXT("Other text is refused"), FindInvitation(TEXT("Hallo"), Code) == EClip::Missing && Code.IsEmpty());
	TestTrue(TEXT("An empty clipboard is named"), FindInvitation(TEXT(" \r\n"), Code) == EClip::Blank);

	const FString Full(TEXT("Der Raum ist bereits voll.")), Other(TEXT("Etwas anderes."));
	TestTrue(TEXT("A known answer keeps its text and gets a step"), WithAdvice(Full, false).StartsWith(Full) && WithAdvice(Full, false).Len() > Full.Len());
	TestTrue(TEXT("An unknown answer is unchanged"), WithAdvice(Other, true) == Other);

	FClawNet Table;
	Table.State = FClawNet::Lobby;
	Table.bHost = true;
	Table.Players = 4;
	Table.Names = {TEXT("Rot"), TEXT("Blau"), TEXT("Gelb"), FString()};
	Table.Message = TEXT("Warte auf die Zusage von Blau …");
	TestTrue(TEXT("An open seat is counted first"), StartLock(Table).StartsWith(TEXT("Noch 1 frei.")));
	Table.Names[3] = TEXT("Mond");
	TestTrue(TEXT("A full table names the missing consent"), StartLock(Table).Contains(TEXT("Zusage")) && !StartLock(Table).Contains(TEXT("frei")));
	Table.Message = TEXT("Blau antwortet gerade nicht …");
	TestTrue(TEXT("A silent player is no missing consent"), StartLock(Table).Contains(TEXT("antwortet")) && !StartLock(Table).Contains(TEXT("frei")));

	Table.Link = TEXT("guest");
	TestTrue(TEXT("Several guests are counted without the host"), HostLink(Table) == TEXT("3 Gäste verbunden"));
	Table.Names = {TEXT("Rot"), TEXT("Blau"), FString(), FString()};
	TestTrue(TEXT("The first guest is named"), HostLink(Table) == TEXT("Erster Gast verbunden"));
	Table.Link = TEXT("lost");
	TestTrue(TEXT("A lost line is no open room"), HostLink(Table) == TEXT("Verbindung verloren"));
	Table.Link = TEXT("shared");
	TestTrue(TEXT("Without a guest only the Funnel is claimed"), HostLink(Table) == TEXT("Freigabe gestartet"));

	const TArray<FString> Earlier = {TEXT("Rot"), TEXT("Blau"), FString(), TEXT("Mond")};
	Table.Names = {TEXT("Rot"), TEXT("Blau"), TEXT("Mond")};
	Table.Players = 3;
	Table.Seat = 1;
	TestTrue(TEXT("A smaller room reports no arrival"), SeatNews(Earlier, Table).Contains(TEXT("3 Plätze")) && !SeatNews(Earlier, Table).Contains(TEXT("ist da")));
	Table.Seat = 2;
	TestTrue(TEXT("A smaller room names the new seat"), SeatNews(Earlier, Table).Contains(TEXT("Platz 3 · Grün")));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FClawLobbyUpdateTest, "Clawtillery.Lobby.Update",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::ClientContext | EAutomationTestFlags::ProductFilter)

bool FClawLobbyUpdateTest::RunTest(const FString& Parameters)
{
	const TCHAR* const New = TEXT("20261226-091222");
	const TCHAR* const Newer = TEXT("20261227-101500");
	double Clock = 100.;
	FClawUpdate Update;
	// Every answer comes a second later, so the short rest of a new step is over unless it is tested.
	const auto Answer = [&Update, &Clock](const TCHAR* Word, const TCHAR* Release)
	{
		const auto Net = MakeShared<FJsonObject>();
		Net->SetBoolField(TEXT("host"), false);
		Net->SetStringField(TEXT("update"), Word);
		Net->SetStringField(TEXT("localRelease"), TEXT("20261220-080000"));
		Net->SetStringField(TEXT("targetRelease"), Release);
		Net->SetNumberField(TEXT("updateBytes"), 1000.);
		Net->SetNumberField(TEXT("receivedBytes"), 5000.);
		Clock += 1.;
		return Update.Read(*Net, Clock);
	};
	const auto Press = [&Update, &Clock]() { return Update.Press(FClawUpdate(Update), Clock + .5); };
	const auto Sends = [&Update](const TCHAR* Word)
	{
		const TCHAR* Ask = Update.TakeAsk();
		return Ask && FCString::Strcmp(Ask, Word) == 0;
	};

	TestTrue(TEXT("An answer without the field is normal"), Update.Read(FJsonObject(), Clock) && Update.Step == FClawUpdate::None);
	TestFalse(TEXT("Nothing to confirm without an offer"), Press());
	TestFalse(TEXT("An unknown step is refused"), Answer(TEXT("Offer"), New));
	TestFalse(TEXT("An offer needs a valid release"), Answer(TEXT("offer"), TEXT("C:\\Spiel")));
	TestFalse(TEXT("A restart out of nowhere is refused"), Answer(TEXT("restart"), New));

	TestTrue(TEXT("The offer is taken, received bytes are limited"), Answer(TEXT("offer"), New) && Update.Got <= Update.Total);
	TestNull(TEXT("Nothing is sent without a press"), Update.TakeAsk());
	TestFalse(TEXT("A press right after the change does not count"), Update.Press(FClawUpdate(Update), Clock + .1));
	TestFalse(TEXT("A press on another screen does not count"), Update.Press(FClawUpdate(), Clock + .5));
	TestTrue(TEXT("One press asks for the download"), Press() && Sends(TEXT("download")));
	TestTrue(TEXT("The request is spent"), Answer(TEXT("offer"), New) && !Press() && !Update.TakeAsk());
	TestTrue(TEXT("A failed download may be tried again"), Answer(TEXT("loading"), New) && !Press() && Answer(TEXT("offer"), New) && Press());
	TestTrue(TEXT("Another release voids an unsent request"), Answer(TEXT("offer"), Newer) && !Update.TakeAsk());

	TestTrue(TEXT("A withdrawn request is not sent"), Answer(TEXT("ready"), New) && Press());
	Update.Withdraw();
	TestNull(TEXT("Nothing is left after the withdrawal"), Update.TakeAsk());
	TestTrue(TEXT("An unsent request allows no restart"), Press() && !Answer(TEXT("restart"), New));
	TestTrue(TEXT("The installation is asked for once"), Answer(TEXT("ready"), New) && Press() && Sends(TEXT("install")) && !Update.TakeAsk());
	Update.Withdraw();
	TestTrue(TEXT("A sent request stays valid while it is handled"), Answer(TEXT("ready"), New) && !Press());
	TestTrue(TEXT("The own request allows the restart"), Answer(TEXT("restart"), New) && Update.Step == FClawUpdate::Restart);

	Update = FClawUpdate();
	TestTrue(TEXT("The consent belongs to one release"), Answer(TEXT("ready"), New) && Press() && Sends(TEXT("install")) && !Answer(TEXT("restart"), Newer));
	return true;
}
#endif

void AClawController::ShowRoom()
{
	if (auto* HUD = Cast<AClawHUD>(GetHUD())) { HUD->Room = Room; }
}

void AClawController::Flash(const TCHAR* Text)
{
	Room.Flash = Text;
	FlashUntil = FPlatformTime::Seconds() + ClawLobbyUi::FlashSeconds;
}

void AClawController::ClearNetNotice()
{
	auto* HUD = Cast<AClawHUD>(GetHUD());
	if (HUD && !NetNotice.IsEmpty() && HUD->Problem == NetNotice) { HUD->Problem.Empty(); }
	NetNotice.Empty();
}

void AClawController::BeginHostCheck()
{
	auto* HUD=Cast<AClawHUD>(GetHUD());
	if (!HUD) return;
	HUD->bHostReady=HUD->bHostPending=false;
	HUD->bHostChecking=true;
	HUD->HostStatus=TEXT("Tailscale, HTTPS und Funnel werden gepr\u00FCft ...");
	if (HostCheck.IsValid() && !HostCheck.IsReady()) return;
	const FString Guard=FPaths::ConvertRelativePathToFull(FPaths::ProjectDir()/TEXT("runtime/ClawGuard.exe"));
	// No UObject access in the worker. Only --check can run before explicit confirmation.
	HostCheck=Async(EAsyncExecution::ThreadPool,[Guard]() -> FString
	{
		void* ReadEnd=nullptr;
		void* WriteEnd=nullptr;
		if (!FPlatformProcess::CreatePipe(ReadEnd,WriteEnd)) return FString(TEXT("Pr\u00FCfkanal nicht verf\u00FCgbar."));
		ON_SCOPE_EXIT { FPlatformProcess::ClosePipe(ReadEnd,WriteEnd); };
		FProcHandle CheckProcess=FPlatformProcess::CreateProc(*Guard,TEXT("--check"),false,true,true,nullptr,0,nullptr,WriteEnd);
		if (!CheckProcess.IsValid()) return FString(TEXT("ClawGuard.exe konnte nicht gestartet werden."));
		ON_SCOPE_EXIT { FPlatformProcess::CloseProc(CheckProcess); };
		const double Limit=FPlatformTime::Seconds()+20.;
		FString Message;
		while (FPlatformProcess::IsProcRunning(CheckProcess))
		{
			Message+=FPlatformProcess::ReadPipe(ReadEnd);
			if (Message.Len()>4096 || FPlatformTime::Seconds()>=Limit)
			{
				FPlatformProcess::TerminateProc(CheckProcess);
				return FString(TEXT("Pr\u00FCfung abgebrochen. Tailscale pr\u00FCfen und erneut versuchen."));
			}
			FPlatformProcess::Sleep(.025f);
		}
		Message+=FPlatformProcess::ReadPipe(ReadEnd);
		int32 ExitCode=-1;
		if (FPlatformProcess::GetProcReturnCode(CheckProcess,&ExitCode))
		{
			Message.TrimStartAndEndInline();
			if (ExitCode==0 && Message==TEXT("OK")) return FString();
			if (Message.RemoveFromStart(TEXT("FAIL "))) return Message.Left(160);
		}
		return FString(TEXT("Pr\u00FCfung fehlgeschlagen. Bitte Spielordner und ClawGuard.exe pr\u00FCfen."));
	});
}

bool AClawController::TickInvite()
{
	if (bProbe) { return false; }
	if (bAskHost)
	{
		auto* HUD=Cast<AClawHUD>(GetHUD());
		if (HUD && Pressed(EKeys::R)) { HUD->bHostKeep=!HUD->bHostKeep; }
		if (Pressed(EKeys::Escape)) { bAskHost=false; }
		else if (HUD && HostCheck.IsValid() && HostCheck.IsReady())
		{
			const FString Error=HostCheck.Consume();
			HUD->bHostChecking=false;
			HUD->bHostReady=Error.IsEmpty();
			// Answer of ClawGuard --check while the marker of an earlier room is still there.
			HUD->bHostPending=Error.StartsWith(TEXT("Schutz wird noch verwaltet"),ESearchCase::CaseSensitive);
			HUD->HostStatus=HUD->bHostReady?TEXT("Tailscale verbunden. HTTPS und Funnel f\u00FCr 8443 erlaubt. Noch keine Freigabe.")
				:HUD->bHostPending?TEXT("Shields Up ist nach dem letzten Raum noch nicht best\u00E4tigt."):Error;
		}
		else if (Pressed(EKeys::F7)) BeginHostCheck();
		else if (HUD && HUD->bHostReady && Pressed(EKeys::Enter)) StartOnline(true,FString());
		return true;
	}
	if (Pressed(EKeys::F7))
	{
		ClearNetNotice();
		bAskHost = true;
		// Longer access is never carried over from an earlier room.
		if (auto* HUD = Cast<AClawHUD>(GetHUD())) { HUD->bHostKeep = false; }
		BeginHostCheck();
		return true;
	}
	if (Pressed(EKeys::F8))
	{
		JoinFromClipboard();
		return true;
	}
	return false;
}

void AClawController::JoinFromClipboard()
{
	FString Clip, Code;
	FPlatformApplicationMisc::ClipboardPaste(Clip);
	// The clipboard may hold anything private, so its content is never shown.
	switch (ClawLobbyUi::FindInvitation(Clip, Code))
	{
	case ClawLobbyUi::EClip::Good:
		StartOnline(false, Code);
		return;
	case ClawLobbyUi::EClip::Blank:
		NetNotice = TEXT("In der Zwischenablage liegt kein Text. Kopiere zuerst den Code vom Gastgeber und dr\u00FCcke dann F8.");
		break;
	case ClawLobbyUi::EClip::Broken:
		NetNotice = TEXT("Der Einladungscode ist unvollst\u00E4ndig. Kopiere den ganzen Code und dr\u00FCcke noch einmal F8.");
		break;
	case ClawLobbyUi::EClip::Several:
		NetNotice = TEXT("In der Zwischenablage liegen mehrere Einladungen. Kopiere nur die aktuelle und dr\u00FCcke dann F8.");
		break;
	default:
		NetNotice = TEXT("In der Zwischenablage liegt keine g\u00FCltige Einladung. Kopiere den Code vom Gastgeber und dr\u00FCcke dann F8.");
		break;
	}
	if (auto* HUD = Cast<AClawHUD>(GetHUD())) { HUD->Problem = NetNotice; }
}

void AClawController::StartOnline(bool bAsHost, const FString& Code)
{
	// The offline settings and the user's configuration stay untouched.
	bAskHost = bSetupOpen = false;
	Story = 0;
	Seed = -1;
	NoticeUntil = 0.;
	ClearNetNotice();
	Room = FClawNet();
	Room.State = FClawNet::Opening;
	Rematch = FClawRematch();
	NetWish = nullptr;
	Room.bHost = bAsHost;
	if (bAsHost) { Room.Players = Draft.Value[FClawSetup::Players]; }
	ClawLobbyUi::Memo = ClawLobbyUi::FRoomMemo();
	ClawLobbyUi::Observe(Room);
	bOnline = true;
	bHosting = bAsHost;
	bNetStart = bNetControl = false;
	LeaveBy = UpdateQuitAt = 0.;
	JoinCode = Code;
	Invitation.Empty();
	ShowRoom();
	StartGame();
}

void AClawController::LeaveOnline(FString Why, bool bFarewell)
{
	if (bFarewell) { SayFarewell(); }
	// Cleared first, so that a failure below takes the ordinary offline path.
	bOnline = bHosting = bAskHost = bNetStart = bNetControl = false;
	LeaveBy = UpdateQuitAt = 0.;
	Rematch = FClawRematch();
	NetWish = nullptr;
	JoinCode.Empty();
	Invitation.Empty();
	Room = FClawNet();
	ShowRoom();
	const FClawSetup Kept = Draft;
	StartGame();
	OpenSetup(true);
	Draft = Kept;
	Draft.Row = FClawSetup::Map;
	Draft.bFresh = true;
	NetNotice = MoveTemp(Why);
	if (auto* HUD = Cast<AClawHUD>(GetHUD()))
	{
		HUD->bSetup = true;
		HUD->bAskHost = false;
		HUD->Setup = Draft;
		if (HUD->Problem.IsEmpty()) { HUD->Problem = NetNotice; }
	}
}

void AClawController::WriteNet(FJsonObject& Packet, FJsonObject& Init)
{
	const auto Net = MakeShared<FJsonObject>();
	Net->SetStringField(TEXT("role"), bHosting ? TEXT("host") : TEXT("join"));
	if (!bHosting) { Net->SetStringField(TEXT("code"), JoinCode); }
	else if (const auto* HUD = Cast<AClawHUD>(GetHUD()); HUD && HUD->bHostKeep) { Net->SetBoolField(TEXT("keep"), true); }
	JoinCode.Empty();
	Packet.SetObjectField(TEXT("net"), Net);
	Init.SetStringField(TEXT("level"), Draft.LevelKey());
	Init.SetStringField(TEXT("scheme"), Draft.SchemeKey());
	Init.SetNumberField(TEXT("bots"), 0);
	Init.SetNumberField(TEXT("cratesPerRound"), Draft.Value[FClawSetup::Crates]);
	// "Die Zeche" is up to the host. The draft already leaves it out on every other map.
	if (bHosting && Draft.Tide != EClawTide::Map) { Init.SetStringField(TEXT("tideRule"), ClawTideKey(Draft.Tide)); }
	if (bHosting && Draft.HasTavernBill()) { Init.SetBoolField(TEXT("tavernBill"), true); }
}

bool AClawController::TakeNet(const TSharedPtr<FJsonObject>& Frame)
{
	TSharedPtr<FJsonObject> Net;
	const TSharedPtr<FJsonObject>* Found = nullptr;
	if (Frame->TryGetObjectField(TEXT("net"), Found) && Found) { Net = *Found; }
	// The HUD keeps the frame, so the invitation must not stay in it.
	Frame->RemoveField(TEXT("net"));

	FString Key, Text;
	if (Net.IsValid())
	{
		Net->TryGetStringField(TEXT("state"), Key);
		Net->TryGetStringField(TEXT("message"), Text);
		Text = Text.Contains(TEXT("CLAW1.")) ? FString(TEXT("Online-Meldung ausgeblendet.")) : Text.Left(ClawLobbyUi::LongestMessage);
	}
	if (Key == TEXT("error"))
	{
		UE_LOG(LogTemp, Warning, TEXT("Clawtillery: the online session ended with an error"));
		const bool bStarted = Room.State == FClawNet::Play || Room.State == FClawNet::Hold;
		LeaveOnline(Text.IsEmpty() ? FString(TEXT("Die Online-Verbindung wurde beendet.")) : ClawLobbyUi::WithAdvice(Text, bStarted));
		return false;
	}
	FClawNet::EState Next = FClawNet::Off;
	if (Key == TEXT("opening")) { Next = FClawNet::Opening; }
	else if (Key == TEXT("lobby")) { Next = FClawNet::Lobby; }
	else if (Key == TEXT("play")) { Next = FClawNet::Play; }
	else if (Key == TEXT("hold")) { Next = FClawNet::Hold; }
	if (Next == FClawNet::Off)
	{
		Fail(TEXT("Der Online-Dienst liefert keine g\u00FCltigen Daten."));
		return false;
	}
	// Only a guest that is still joining can be offered another version.
	if (bHosting || Next != FClawNet::Opening) { Room.Update = FClawUpdate(); }
	else if (!Room.Update.Read(*Net, FPlatformTime::Seconds()))
	{
		LeaveOnline(TEXT("Die Angaben zum Update waren ungültig. Der Beitritt wurde abgebrochen."));
		return false;
	}
	else if (Room.Update.Step == FClawUpdate::Restart)
	{
		// The helper already waits for the end of this process. From here on no key and no packet counts.
		Room.bAskLeave = false;
		Room.Flash.Empty();
		LeaveBy = 0.;
		UpdateQuitAt = FPlatformTime::Seconds() + ClawLobbyUi::UpdateQuitDelay;
	}

	const FClawNet::EState Before = Room.State;
	const bool bWasCut = ClawLobbyUi::LineCut(Room);
	// Only a rematch leads from a match back to the lobby.
	if (Next == FClawNet::Lobby && (Room.State == FClawNet::Play || Room.State == FClawNet::Hold)) { ReturnToLobby(); }
	Rematch = FClawRematch();
	Net->TryGetBoolField(TEXT("over"), Rematch.bOver);
	Net->TryGetBoolField(TEXT("open"), Rematch.bOpen);
	Net->TryGetBoolField(TEXT("kept"), Rematch.bKept);
	Net->TryGetBoolField(TEXT("asked"), Rematch.bAsked);
	Net->TryGetBoolField(TEXT("agree"), Rematch.bAgree);
	Net->TryGetNumberField(TEXT("rounds"), Rematch.Rounds);
	ClawLobbyUi::Memo.bTidePoints = false;
	Net->TryGetBoolField(TEXT("tidePoints"), ClawLobbyUi::Memo.bTidePoints);
	ClawLobbyUi::Memo.bTideByMap = false;
	Net->TryGetBoolField(TEXT("tideAuto"), ClawLobbyUi::Memo.bTideByMap);
	ClawLobbyUi::Memo.bTavernBill = false;
	Net->TryGetBoolField(TEXT("tavernBill"), ClawLobbyUi::Memo.bTavernBill);
	Room.State = Next;
	Room.Message = Text;
	Room.Link.Reset();
	Net->TryGetStringField(TEXT("link"), Room.Link);
	Room.Left = 0;
	Net->TryGetNumberField(TEXT("left"), Room.Left);
	Room.CompactSeats = 0;
	Net->TryGetNumberField(TEXT("compact"), Room.CompactSeats);
	Room.Seat = INDEX_NONE;
	Net->TryGetNumberField(TEXT("seat"), Room.Seat);
	int32 Total = 0;
	if (Net->TryGetNumberField(TEXT("players"), Total) && Total > 0) { Room.Players = FMath::Min(Total, ClawLobbyUi::MostSeats); }
	const bool bWasReady = Room.bReady;
	Room.bReady = Room.bMine = Room.bDelivering = Room.bSending = false;
	Net->TryGetBoolField(TEXT("delivering"), Room.bDelivering);
	Net->TryGetBoolField(TEXT("sending"), Room.bSending);
	Net->TryGetBoolField(TEXT("ready"), Room.bReady);
	if (Next == FClawNet::Lobby && Room.bReady != bWasReady) { Room.Flash.Empty(); }
	Net->TryGetBoolField(TEXT("mine"), Room.bMine);
	Room.bMine = Room.bMine && Next == FClawNet::Play;
	const TArray<FString> Earlier = MoveTemp(Room.Names);
	Room.Names.Reset();
	const TArray<TSharedPtr<FJsonValue>>* List = nullptr;
	if (Net->TryGetArrayField(TEXT("names"), List) && List)
	{
		for (const TSharedPtr<FJsonValue>& Value : *List)
		{
			if (Room.Names.Num() >= ClawLobbyUi::MostSeats) { break; }
			FString Given;
			if (Value.IsValid()) { Value->TryGetString(Given); }
			Room.Names.Add(Given.Left(ClawLobbyUi::LongestName));
		}
	}
	ClawLobbyUi::Observe(Room);
	if (Before == FClawNet::Lobby && Next == FClawNet::Lobby)
	{
		// After an interruption the room may have changed at several seats, so the own seat comes first.
		const FString News = bWasCut && !ClawLobbyUi::LineCut(Room)
			? FString::Printf(TEXT("Verbindung wieder da. Du hast Platz %d."), Room.Seat + 1)
			: ClawLobbyUi::SeatNews(Earlier, Room);
		if (!News.IsEmpty()) { Flash(*News); }
	}
	else if (Before == FClawNet::Lobby) { Room.Flash.Empty(); }
	else if (Before == FClawNet::Hold && Next == FClawNet::Play) { Flash(TEXT("Weiter geht es. Gehaltene Tasten bitte neu dr\u00FCcken.")); }
	Invitation.Empty();
	if (bHosting && Next == FClawNet::Lobby) { Net->TryGetStringField(TEXT("code"), Invitation); }
	// A start that was not sent yet is void once the room has changed.
	bNetStart = bNetStart && Next == FClawNet::Lobby && Room.bReady;
	return Next == FClawNet::Play;
}

void AClawController::ReleaseKeys()
{
	Events.Reset();
	Held.Reset();
	const auto Release = MakeShared<FJsonObject>();
	Release->SetBoolField(TEXT("clear"), true);
	Events.Add(MakeShared<FJsonValueObject>(Release));
}

// True while the only thing left to do is closing the game or leaving the room.
bool AClawController::TickUpdateExit()
{
	const double Now = FPlatformTime::Seconds();
	if (UpdateQuitAt > 0.)
	{
		ShowRoom();
		if (Now >= UpdateQuitAt)
		{
			// Once. EndPlay() says farewell to the own host process and cleans up as usual.
			UpdateQuitAt = TNumericLimits<double>::Max();
			UKismetSystemLibrary::QuitGame(this, this, EQuitPreference::Quit, false);
		}
		return true;
	}
	if (LeaveBy <= 0.) { return false; }
	// The missing answer has just arrived without a restart, or it takes too long.
	if (!bBusy || Now >= LeaveBy) { LeaveOnline(FString()); }
	else { ShowRoom(); }
	return true;
}

bool AClawController::TickRoomKeys()
{
	const bool bEnter = Pressed(EKeys::Enter);
	const bool bEscape = Pressed(EKeys::Escape);
	if (Room.bAskLeave)
	{
		if (bEscape) { Room.bAskLeave = false; }
		else if (bEnter && bBusy && Room.Update.Step == FClawUpdate::Ready && Room.Update.Ask == FClawUpdate::Sent)
		{
			// The answer on its way may already have started the installation, so it decides: see TickUpdateExit().
			Room.bAskLeave = false;
			LeaveBy = FPlatformTime::Seconds() + ClawLobbyUi::LeaveLimit;
			Flash(TEXT("Der Beitritt wird beendet ..."));
		}
		else if (bEnter) { LeaveOnline(FString()); }
		return true;
	}
	int32& TrimAsk = ClawLobbyUi::Memo.TrimAsk;
	if (TrimAsk > 0 && Room.State == FClawNet::Lobby)
	{
		// The question stays when somebody comes or goes, so that its Enter never starts a match instead.
		if (bEnter && TrimAsk == Room.CompactSeats)
		{
			NetWish = TrimAsk == 2 ? TEXT("trim2") : TEXT("trim3");
			Flash(TEXT("Plätze werden neu verteilt ..."));
		}
		if (bEnter || bEscape) { TrimAsk = 0; }
		return true;
	}
	// On the own turn Escape still closes the arsenal and the overview first.
	const bool bInMenu = Room.bMine && (bMenuOpen || bMapOpen);
	if (Pressed(EKeys::F10) || Pressed(EKeys::End) || ((bEscape || Pressed(EKeys::MiddleMouseButton)) && !bInMenu))
	{
		Room.bAskLeave = true;
		Room.Update.Withdraw();
		if (bNetStart)
		{
			bNetStart = false;
			Room.Flash.Empty();
		}
		return true;
	}
	if (Room.Update.Step != FClawUpdate::None)
	{
		// The HUD still holds what the player last saw. An answer from this very tick is not on screen yet.
		const auto* HUD = Cast<AClawHUD>(GetHUD());
		if (HUD && Pressed(EKeys::U)) { Room.Update.Press(HUD->Room.Update, FPlatformTime::Seconds()); }
		return false;
	}
	TickRematch();
	if (Room.State != FClawNet::Lobby) { return false; }
	if (!bHosting)
	{
		if (bEnter) { Flash(TEXT("Nur der Gastgeber kann das Match starten.")); }
		else if (Pressed(EKeys::F9)) { Flash(TEXT("Nur der Gastgeber kann die Einladung kopieren.")); }
		return false;
	}
	if (Pressed(EKeys::F9))
	{
		if (Invitation.IsEmpty()) { Flash(TEXT("Die Einladung ist noch nicht bereit.")); }
		else
		{
			if (ClawLobbyUi::CopyInvitation(Invitation))
			{
				ClawLobbyUi::Memo.bCopied = true;
				Flash(TEXT("Einladung kopiert. Gib sie nur an deine Mitspieler weiter."));
			}
			else
				Flash(TEXT("Kopieren fehlgeschlagen. Bitte erneut versuchen, bevor du etwas einf\u00FCgst."));
		}
	}
	else if (Pressed(EKeys::R) && (Room.CompactSeats == 2 || Room.CompactSeats == 3))
	{
		TrimAsk = Room.CompactSeats;
	}
	else if (bEnter)
	{
		bNetStart = Room.bReady;
		if (Room.bReady) { Flash(TEXT("Das Match wird gestartet ...")); }
		else { Flash(*ClawLobbyUi::StartLock(Room)); }
	}
	return false;
}

void AClawController::TickOnline(float DeltaSeconds)
{
	if (bBusy) { Receive(); }
	if (bOnline && TickUpdateExit()) { return; }
	// A failure or a confirmed exit has already returned to the offline setup.
	const bool bConsumed = bOnline && TickRoomKeys();
	if (!bOnline) { return; }
	if (bReady && Stage) { Stage->Glide(DeltaSeconds); }
	TickNotice();
	const double Now = FPlatformTime::Seconds();
	if (Now >= FlashUntil) { Room.Flash.Empty(); }

	const bool bPlay = Room.State == FClawNet::Play;
	bFocused = !FSlateApplication::IsInitialized() || FSlateApplication::Get().IsActive();
	const bool bControl = bPlay && Room.bMine && bFocused && !bConsumed && !Room.bAskLeave;
	if (bControl != bNetControl)
	{
		// Both directions start without held keys. The match itself is never paused from here.
		bNetControl = bControl;
		ReleaseKeys();
	}
	else if (bControl) { CaptureKeys(); }
	// During a reconnect Online.hearing still measures the current line.
	// No new dialogue is sent on hold. Let the line finish with its own deadline.
	ShowRoom();

	Accumulator = bPlay ? FMath::Min(Accumulator + double(DeltaSeconds), 8. / 60.) : 0.;
	if (bBusy) { return; }
	const int32 Steps = static_cast<int32>(FMath::FloorToInt(Accumulator * 60. + 1.e-6));
	const bool bPoll = !bPlay && Now - SentAt >= ClawLobbyUi::PollSeconds;
	if (Steps == 0 && Events.IsEmpty() && !bNetStart && !NetWish && !bPoll) { return; }
	Accumulator = FMath::Max(0., Accumulator - Steps / 60.);
	if (Stage) { Stage->Expect(Steps); }
	Send(Steps, false);
}

float AClawHUD::KeyChip(const FString& Key, const FString& Action, float X, float Y)
{
	using namespace ClawLobbyUi;
	const float Size = 26.f, KeyW = TextWidth(Key, Size) + 18.f;
	Fill(DeepTeal, X, Y, KeyW, 34.f);
	Label(Key, X + 9.f, Y + 4.f, Size, Gold);
	Label(Action, X + KeyW + 10.f, Y + 4.f, Size, Cream);
	return X + KeyW + TextWidth(Action, Size) + 44.f;
}

void AClawHUD::DrawInvite(float X, float Y, float W)
{
	using namespace ClawLobbyUi;
	const float Width=(W-12.f)*.5f;
	for (int32 i=0;i<2;++i)
	{
		const float L=X+i*(Width+12.f);
		const FLinearColor Highlight=i?Srgb(140,193,248):Teal;
		Fill(Srgb(17,34,58),L,Y,Width,104.f);
		Fill(Highlight,L,Y,Width,4.f);
		Badge(i ? EClawIcon::Invite : EClawIcon::Globe,L+48.f,Y+54.f,60.f);
		Label(i ? TEXT("Beitreten") : TEXT("Raum hosten"),L+88.f,Y+16.f,34.f,Cream,0.f,Width-176.f);
		Label(i ? FString(TEXT("Code aus Zwischenablage")) : FString::Printf(TEXT("Online f\u00FCr %d Spieler"),Setup.Value[FClawSetup::Players]),L+88.f,Y+59.f,26.f,Highlight,0.f,Width-104.f);
		Fill(Highlight,L+Width-73.f,Y+17.f,56.f,34.f);
		Label(i ? TEXT("F8") : TEXT("F7"),L+Width-45.f,Y+21.f,26.f,Solid,.5f);
		Button(i ? EKeys::F8 : EKeys::F7,L,Y,Width,104.f);
	}
}

void AClawHUD::DrawAskHost()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Host);
	const int32 Seats = Setup.Value[FClawSetup::Players];
	const FLinearColor Danger = Srgb(70, 20, 34);
	const float W = 1320.f, H = 876.f, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f, KeyY = Y + 790.f;
	const float L = X + 48.f, InW = W - 96.f, BodyX = L + 100.f, BodyW = InW - 128.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
		return PX + PlateW + 20.f;
	};
	const auto Tile = [this, Y](EClawIcon Icon, const FString& Words, float PX, float TileW)
	{
		Fill(Slot, PX, Y + 160.f, TileW, 68.f);
		Fill(Teal, PX, Y + 225.f, TileW, 3.f);
		Badge(Icon, PX + 40.f, Y + 192.f, 54.f);
		Label(Words, PX + 76.f, Y + 178.f, 27.f, Cream, 0.f, TileW - 90.f);
	};

	Fill(Shade, 0.f, 0.f, ViewW, ViewH);
	Panel(X, Y, W, H, Gold);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(DeepTeal, X + 8.f, Y + 8.f, W - 16.f, 124.f);
	Fill(Gold, X + 8.f, Y + 132.f, W - 16.f, 4.f);
	Disc(X + 96.f, Y + 70.f, 50.f, Solid);
	Ring(X + 96.f, Y + 70.f, 50.f, Gold, 4.f);
	Badge(EClawIcon::Globe, X + 96.f, Y + 70.f, 72.f);
	Label(TEXT("Online hosten?"), X + 168.f, Y + 38.f, 62.f, Gold, 0.f, W - 328.f);
	Kitty(0, 0, 0, 0, X + W - 88.f, Y + 70.f, 104.f);

	Tile(EClawIcon::Map, Setup.Text(FClawSetup::Map), L, 330.f);
	Tile(EClawIcon::Rules, Setup.Text(FClawSetup::Rules), L + 344.f, 330.f);
	Tile(EClawIcon::People, FString::Printf(TEXT("%d Spieler"), Seats), L + 688.f, 232.f);
	Tile(EClawIcon::Cat, CatsText(Setup.Value[FClawSetup::Cats]), L + 934.f, 290.f);

	const FLinearColor StateColor = bHostChecking ? Gold : bHostReady ? Teal : Alarm;
	Fill(Slot,L,Y+246.f,InW,130.f);
	Fill(StateColor,L,Y+246.f,8.f,130.f);
	Badge(bHostChecking ? EClawIcon::Clock : bHostReady ? EClawIcon::Globe : EClawIcon::Warning,L+52.f,Y+311.f,64.f);
	Label(HostStatus,BodyX,Y+260.f,30.f,StateColor,0.f,BodyW);
	// The guard repairs the protection at every start of the simulation, see recoverShields in Host.cjs.
	Paragraph(bHostPending
		? TEXT("Kurz nach dem Schlie\u00DFen ist das normal. Sonst Tailscale verbinden und ein Match oder das Spiel neu starten, ")
			TEXT("dann pr\u00FCft Clawtillery den Schutz erneut.")
		: TEXT("Nur der Host braucht Tailscale. Anmelden, HTTPS und Funnel f\u00FCr diesen PC freigeben. ")
			TEXT("Danach Raum \u00F6ffnen und den Code privat teilen. G\u00E4ste kopieren ihn und klicken auf Beitreten."),
		BodyX,Y+301.f,BodyW,25.f,Cream);

	Fill(Danger,L,Y+390.f,InW,136.f);
	Fill(Alarm,L,Y+390.f,8.f,136.f);
	Badge(EClawIcon::Shield,L+52.f,Y+457.f,64.f);
	Paragraph(TEXT("Solange der Raum offen ist, wird Shields Up in Tailscale f\u00FCr den ganzen Computer ausgeschaltet. ")
		TEXT("Ger\u00E4te in deinem Tailnet k\u00F6nnen dann auch andere Dienste dieses Computers erreichen."),
		BodyX,Y+403.f,BodyW,27.f,Cream);

	Fill(Danger,L,Y+540.f,InW,136.f);
	Fill(Alarm,L,Y+540.f,8.f,136.f);
	Badge(EClawIcon::Warning,L+52.f,Y+608.f,64.f);
	Paragraph(TEXT("Funnel ver\u00F6ffentlicht den Raum im Internet auf Port 8443. Zum Mitspielen ist der private Code n\u00F6tig. ")
		TEXT("Beim Schlie\u00DFen beendet das Spiel die Freigabe und schaltet Shields Up wieder ein."),
		BodyX,Y+553.f,BodyW,27.f,Cream);

	// Off by default. Two minutes are KEEP in runtime/Room.cjs.
	const FLinearColor KeepTint = bHostKeep ? Gold : Muted;
	Fill(Slot,L,Y+690.f,InW,84.f);
	Fill(KeepTint,L,Y+690.f,8.f,84.f);
	Fill(KeepTint,L+32.f,Y+712.f,40.f,40.f);
	Fill(Solid,L+35.f,Y+715.f,34.f,34.f);
	if (bHostKeep) { Fill(Gold,L+42.f,Y+722.f,20.f,20.f); }
	KeyChip(TEXT("R"),TEXT("Nach dem Match bis zu zwei Minuten f\u00FCr Revanche offen halten"),BodyX,Y+697.f);
	Label(TEXT("Nur f\u00FCr diesen Raum. So lange bleibt er \u00F6ffentlich erreichbar und Shields Up ausgeschaltet."),BodyX,Y+738.f,23.f,Muted,0.f,BodyW-96.f);
	Label(bHostKeep ? TEXT("An") : TEXT("Aus"),L+InW-28.f,Y+712.f,34.f,KeepTint,1.f);
	Button(EKeys::R,L,Y+690.f,InW,84.f);

	float NextX=L;
	if (bHostReady)
		NextX=Plate(EClawIcon::Play,EKeys::Enter,TEXT("Enter"),TEXT("Raum \u00F6ffnen"),NextX,KeyY,Gold);
	else
	{
		Fill(Slot,L,KeyY,320.f,60.f);
		Badge(EClawIcon::Lock,L+36.f,KeyY+30.f,46.f);
		Label(TEXT("Raum \u00F6ffnen"),L+70.f,KeyY+15.f,27.f,Muted);
		NextX=L+340.f;
	}
	if (!bHostChecking)
		NextX=Plate(EClawIcon::Restart,EKeys::F7,TEXT("F7"),TEXT("Erneut pr\u00FCfen"),NextX,KeyY,Teal);
	Plate(EClawIcon::Back,EKeys::Escape,TEXT("Esc"),TEXT("Abbrechen"),L+InW-300.f,KeyY,Muted);
}

void AClawHUD::DrawAskLeave()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Leave);
	const bool bMatch = Room.State == FClawNet::Play || Room.State == FClawNet::Hold;
	const bool bDone = bMatch && bOver && Frame.IsValid();
	// The host confirms a smaller room in the same dialog. Its own layer keeps a double click from answering.
	const int32 Trim = Room.bAskLeave ? 0 : Memo.TrimAsk;
	const bool bTrimFits = Trim == Room.CompactSeats;
	// Any player who leaves a running match ends it for the whole room.
	const bool bEndsAll = Trim == 0 && !bDone && (Room.bHost || bMatch);
	FString Outcome;
	if (Trim > 0 && bTrimFits) { Outcome = TEXT("Freie Plätze entfallen, Platz und Farbe können wechseln. Danach sagen alle Gäste mit F5 neu zu."); }
	else if (Trim > 0) { Outcome = TEXT("Die Besetzung hat sich gerade geändert. Es wird nichts verkleinert."); }
	else if (bDone && RematchOf(*this).bKept) { Outcome = TEXT("Der Raum schließt dann sofort für alle. Eine Revanche mit diesem Code ist nicht mehr möglich."); }
	else if (bDone && Room.bSending) { Outcome = TEXT("Das Ergebnis wird noch an deine Mitspieler \u00FCbertragen. Warte am besten einen Moment."); }
	else if (bDone) { Outcome = TEXT("Das Match ist vorbei. Du kommst zur\u00FCck ins Men\u00FC."); }
	else if (bMatch) { Outcome = TEXT("Die laufende Partie endet dann f\u00FCr alle. Ein erneuter Beitritt ist nicht m\u00F6glich."); }
	else if (Room.bHost) { Outcome = TEXT("Du bist Gastgeber. Der Raum schlie\u00DFt dann f\u00FCr alle Mitspieler."); }
	else if (Room.State == FClawNet::Lobby) { Outcome = TEXT("Dein Platz wird frei. Mit derselben Einladung kannst du zur\u00FCckkommen, solange der Raum offen ist und ein Platz frei bleibt."); }
	else if (Room.Update.Step == FClawUpdate::Ready && Room.Update.Ask == FClawUpdate::Sent)
	{
		Outcome = TEXT("Die Installation ist schon angefordert. Hat sie bereits begonnen, schlie\u00DFt sich das Spiel trotzdem.");
	}
	else if (Room.Update.Step != FClawUpdate::None) { Outcome = TEXT("Beitritt und Update werden abgebrochen. Du beh\u00E4ltst deine bisherige Version und kommst zur\u00FCck ins Men\u00FC."); }
	else { Outcome = TEXT("Der Beitritt wird abgebrochen. Du kommst zur\u00FCck ins Men\u00FC."); }
	const FLinearColor Accent = bEndsAll ? Alarm : Gold;
	const FLinearColor Banner = bEndsAll ? Srgb(104, 24, 40) : DeepTeal;
	const float W = 1080.f, H = 334.f, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f;
	const float L = X + 48.f, InW = W - 96.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
		return PX + PlateW + 20.f;
	};

	Fill(Shade, 0.f, 0.f, ViewW, ViewH);
	Panel(X, Y, W, H, Accent);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(Banner, X + 8.f, Y + 8.f, W - 16.f, 112.f);
	Fill(Accent, X + 8.f, Y + 120.f, W - 16.f, 4.f);
	Disc(X + 92.f, Y + 64.f, 46.f, Solid);
	Ring(X + 92.f, Y + 64.f, 46.f, Accent, 4.f);
	Badge(Trim > 0 ? EClawIcon::People : EClawIcon::Exit, X + 92.f, Y + 64.f, 68.f);
	Label(Trim > 0 ? FString::Printf(TEXT("Auf %d Plätze verkleinern?"), Trim) : FString(TEXT("Raum verlassen?")), X + 160.f, Y + 35.f, 56.f, Cream, 0.f, W - 312.f);
	Kitty(0, 0, 0, 0, X + W - 84.f, Y + 64.f, 94.f);

	Fill(bEndsAll ? Srgb(70, 20, 34) : Slot, L, Y + 144.f, InW, 80.f);
	Fill(Accent, L, Y + 144.f, 8.f, 80.f);
	Badge(bEndsAll ? EClawIcon::Warning : Trim > 0 ? EClawIcon::Teams : EClawIcon::Home, L + 48.f, Y + 184.f, 58.f);
	const float OutcomeW = InW - 112.f;
	Paragraph(Outcome, L + 88.f, Y + (TextWidth(Outcome, 28.f) <= OutcomeW ? 170.f : 151.f), OutcomeW, 28.f, Cream);

	float NextX = L;
	if (Trim == 0) { NextX = Plate(EClawIcon::Exit, EKeys::Enter, TEXT("Enter"), TEXT("Verlassen"), L, Y + 248.f, Accent); }
	else if (bTrimFits) { NextX = Plate(EClawIcon::People, EKeys::Enter, TEXT("Enter"), TEXT("Verkleinern"), L, Y + 248.f, Accent); }
	Plate(EClawIcon::Back, EKeys::Escape, TEXT("Esc"), Trim > 0 ? TEXT("Abbrechen") : TEXT("Hierbleiben"), NextX, Y + 248.f, Teal);
}

void AClawHUD::DrawAskQuit()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Quit);
	const float W = 1080.f, H = 334.f, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f;
	const float L = X + 48.f, InW = W - 96.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
		return PX + PlateW + 20.f;
	};

	Fill(Shade, 0.f, 0.f, ViewW, ViewH);
	Panel(X, Y, W, H, Gold);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(DeepTeal, X + 8.f, Y + 8.f, W - 16.f, 112.f);
	Fill(Gold, X + 8.f, Y + 120.f, W - 16.f, 4.f);
	Disc(X + 92.f, Y + 64.f, 46.f, Solid);
	Ring(X + 92.f, Y + 64.f, 46.f, Gold, 4.f);
	Badge(EClawIcon::Exit, X + 92.f, Y + 64.f, 68.f);
	Label(TEXT("Spiel beenden?"), X + 160.f, Y + 35.f, 56.f, Cream, 0.f, W - 312.f);
	Kitty(0, 0, 0, 0, X + W - 84.f, Y + 64.f, 94.f);

	Fill(Slot, L, Y + 144.f, InW, 80.f);
	Fill(Gold, L, Y + 144.f, 8.f, 80.f);
	Badge(EClawIcon::Warning, L + 48.f, Y + 184.f, 58.f);
	Label(TEXT("Clawtillery wird geschlossen. Ein angehaltenes Match geht verloren."), L + 88.f, Y + 170.f, 28.f, Cream, 0.f, InW - 112.f);

	const float NextX = Plate(EClawIcon::Exit, EKeys::Enter, TEXT("Enter"), TEXT("Spiel beenden"), L, Y + 248.f, Gold);
	Plate(EClawIcon::Back, EKeys::Escape, TEXT("Esc"), TEXT("Abbrechen"), NextX, Y + 248.f, Teal);
}

// Replaces the room card while the versions differ. The backdrop comes from DrawLobby().
void AClawHUD::DrawUpdate()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Update);
	struct FStepText
	{
		const TCHAR* Title;
		const TCHAR* News; // only while the room sends no message
		EClawIcon Icon;
	};
	static const FStepText Texts[] = { // in the order of FClawUpdate::EStep
		{TEXT(""), TEXT(""), EClawIcon::Globe},
		{TEXT("Version wird geprüft"), TEXT("Die passende Version wird gesucht ..."), EClawIcon::Globe},
		{TEXT("Passende Version nötig"), TEXT("Der Gastgeber spielt mit einer anderen Version. Zum Mitspielen brauchst du dieselbe."), EClawIcon::Globe},
		{TEXT("Version wird geladen"), TEXT("Du kannst jederzeit abbrechen. An deinem Spiel ändert sich dabei nichts."), EClawIcon::Clock},
		{TEXT("Bereit zur Installation"), TEXT("Installiert wird erst, wenn du es bestätigst. Clawtillery schließt sich dann."), EClawIcon::Save},
		{TEXT("Clawtillery wird geschlossen"), TEXT("Die Installation läuft danach von selbst weiter. Bitte den Spielordner nicht verschieben."), EClawIcon::Restart}
	};
	static_assert(UE_ARRAY_COUNT(Texts) == FClawUpdate::Restart + 1, "One text per step");
	struct FPromise
	{
		EClawIcon Icon;
		const TCHAR* Words;
	};
	static const FPromise Promises[] = {
		{EClawIcon::Shield, TEXT("Dein Profil mit Teams und Einstellungen bleibt erhalten.")},
		{EClawIcon::Save, TEXT("Die bisherige Version wird vorher gesichert.")},
		{EClawIcon::Invite, TEXT("Nach dem Neustart mit derselben Einladung wieder beitreten: Code kopieren, dann F8.")}
	};

	const FClawUpdate& Offer = Room.Update;
	const FStepText& Shown = Texts[Offer.Step];
	const bool bLoading = Offer.Step == FClawUpdate::Loading, bClosing = Offer.Step == FClawUpdate::Restart;
	const bool bWhole = Offer.Step == FClawUpdate::Ready || bClosing;
	const float W = 1320.f, H = 766.f, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f;
	const float L = X + 48.f, InW = W - 96.f, BodyX = L + 92.f, BodyW = InW - 116.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
	};
	const auto Version = [this, Y](const TCHAR* Whose, const FString& Release, const TCHAR* Note, float PX, float CardW, const FLinearColor& Rim)
	{
		Fill(Slot, PX, Y + 156.f, CardW, 112.f);
		Fill(Rim, PX, Y + 156.f, CardW, 4.f);
		Label(Whose, PX + 24.f, Y + 170.f, 24.f, Rim, 0.f, CardW - 48.f);
		Label(Release.IsEmpty() ? FString(TEXT("Noch unbekannt")) : Release, PX + 24.f, Y + 196.f, 36.f, Cream, 0.f, CardW - 48.f);
		if (Release.IsEmpty()) { return; }
		Label(FString::Printf(TEXT("Stand %s.%s.%s%s"), *Release.Mid(6, 2), *Release.Mid(4, 2), *Release.Left(4), Note),
			PX + 24.f, Y + 236.f, 22.f, Muted, 0.f, CardW - 48.f);
	};

	Panel(X, Y, W, H, Gold);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(DeepTeal, X + 8.f, Y + 8.f, W - 16.f, 124.f);
	Fill(Gold, X + 8.f, Y + 132.f, W - 16.f, 4.f);
	Disc(X + 96.f, Y + 70.f, 50.f, Solid);
	Ring(X + 96.f, Y + 70.f, 50.f, Gold, 4.f);
	Badge(Shown.Icon, X + 96.f, Y + 70.f, 72.f);
	Label(Shown.Title, X + 168.f, Y + 38.f, 62.f, Gold, 0.f, W - 328.f);
	Kitty(0, 0, 0, 0, X + W - 88.f, Y + 70.f, 104.f);

	const float CardW = (InW - 88.f) * .5f;
	const bool bOlder = !Offer.Local.IsEmpty() && !Offer.Target.IsEmpty() && Offer.Target < Offer.Local;
	Version(TEXT("Deine Version"), Offer.Local, TEXT(""), L, CardW, Muted);
	Badge(EClawIcon::Play, L + InW * .5f, Y + 212.f, 56.f);
	Version(TEXT("Version vom Gastgeber"), Offer.Target, bOlder ? TEXT(" · älter als deine") : TEXT(""), L + InW - CardW, CardW, Gold);

	FString Amount;
	if (bWhole) { Amount = Offer.Total > 0. ? TEXT("Vollständig geladen, ") + AboutMegabytes(Offer.Total) : FString(TEXT("Vollständig geladen")); }
	else if (Offer.Total <= 0.) { Amount = bLoading ? TEXT("Wird geladen ...") : TEXT("Die Größe wird ermittelt ..."); }
	else if (bLoading) { Amount = FString::Printf(TEXT("%s von %s geladen"), *Megabytes(Offer.Got), *AboutMegabytes(Offer.Total)); }
	else { Amount = TEXT("Download: ") + AboutMegabytes(Offer.Total); }
	const float Share = bWhole ? 1.f : Offer.Total > 0. ? static_cast<float>(Offer.Got / Offer.Total) : 0.f;
	Fill(Slot, L, Y + 284.f, InW, 108.f);
	Fill(Teal, L, Y + 284.f, 6.f, 108.f);
	Badge(EClawIcon::Crate, L + 48.f, Y + 338.f, 60.f);
	Label(Amount, BodyX, Y + 300.f, 30.f, Cream, 0.f, BodyW - 110.f);
	// The last percent belongs to the check of the finished download.
	if (bLoading && Offer.Total > 0.) { Label(FString::Printf(TEXT("%d %%"), FMath::Min(99, FMath::FloorToInt32(Share * 100.f))), BodyX + BodyW, Y + 300.f, 30.f, Teal, 1.f); }
	Fill(Solid, BodyX, Y + 350.f, BodyW, 20.f);
	if (Offer.Step == FClawUpdate::Check || (bLoading && Offer.Total <= 0.))
	{
		const float Sweep = .5f - .5f * static_cast<float>(FMath::Cos(FMath::Fmod(FPlatformTime::Seconds() * 1.6, 6.283185307179586)));
		Fill(Teal, BodyX + BodyW * .8f * Sweep, Y + 350.f, BodyW * .2f, 20.f);
	}
	else { Fill(Teal, BodyX, Y + 350.f, BodyW * Share, 20.f); }

	const FString News = !Room.Flash.IsEmpty() ? Room.Flash : !Room.Message.IsEmpty() ? Room.Message : FString(Shown.News);
	Fill(Slot, L, Y + 408.f, InW, 92.f);
	Fill(Gold, L, Y + 408.f, 6.f, 92.f);
	Badge(EClawIcon::Book, L + 48.f, Y + 454.f, 60.f);
	Paragraph(News, BodyX, Y + (TextWidth(News, 28.f) <= BodyW ? 439.f : 418.f), BodyW, 28.f, Cream);

	float LineY = Y + 518.f;
	for (const FPromise& Promise : Promises)
	{
		Badge(Promise.Icon, L + 48.f, LineY + 20.f, 42.f);
		Label(Promise.Words, BodyX, LineY + 5.f, 27.f, Cream, 0.f, BodyW);
		LineY += 48.f;
	}

	const float KeyY = Y + 682.f;
	const bool bChoice = Offer.Step == FClawUpdate::Offer || Offer.Step == FClawUpdate::Ready;
	if (bChoice && Offer.Ask == FClawUpdate::Idle)
	{
		if (bWhole) { Plate(EClawIcon::Restart, EKeys::U, TEXT("U"), TEXT("Installieren und schließen"), L, KeyY, Gold); }
		else { Plate(EClawIcon::Crate, EKeys::U, TEXT("U"), TEXT("Version laden"), L, KeyY, Gold); }
	}
	else if (bChoice)
	{
		const FString Wait(TEXT("Wird angefordert ..."));
		Fill(Slot, L, KeyY, TextWidth(Wait, 26.f) + 92.f, 60.f);
		Badge(EClawIcon::Clock, L + 36.f, KeyY + 30.f, 46.f);
		Label(Wait, L + 68.f, KeyY + 17.f, 26.f, Muted);
	}
	if (!bClosing)
	{
		// Always in the same place, so a click never lands on a button that has just moved there.
		const FString Key(TEXT("Esc")), Words(TEXT("Abbrechen"));
		Plate(EClawIcon::Back, EKeys::Escape, Key, Words, L + InW - TextWidth(Key, 26.f) - TextWidth(Words, 26.f) - 120.f, KeyY, Muted);
	}
	if (Room.bAskLeave) { DrawAskLeave(); }
}

void AClawHUD::DrawLobby()
{
	using namespace ClawLobbyUi;
	BlockMenu(EClawLayer::Lobby);
	static const FLinearColor FarSea = Srgb(10, 50, 72);
	const bool bLobby = Room.State == FClawNet::Lobby, bOpening = Room.State == FClawNet::Opening, bCut = LineCut(Room);
	const bool bUnproven = bLobby && Room.bHost && Room.Link == TEXT("shared"), bNoName = bOpening && Room.Link == TEXT("dns");
	// All four seats are shown as soon as the size of the room is known.
	const int32 Seats = FMath::Clamp(Room.Players, 0, MostSeats), Free = FreeSeats(Room);
	const int32 Cards = Seats > 0 ? MostSeats : 0, Decks = (Cards + 1) / 2;
	const FClawRematch Revenge = RematchOf(*this);
	const bool bNextMap = bLobby && Room.bHost && Revenge.Rounds > 0;
	const float W = 1560.f, H = 512.f + 168.f * Decks, X = (ViewW - W) * .5f, Y = (ViewH - H) * .5f;
	const float L = X + 48.f, EdgeR = X + W - 48.f, InW = W - 96.f;
	const float CardW = (InW - 20.f) * .5f, CardH = 148.f;
	const auto Plate = [this](EClawIcon Icon, const FKey& Trigger, const FString& Key, const FString& Words, float PX, float PY, const FLinearColor& Rim)
	{
		const float PlateW = TextWidth(Key, 26.f) + TextWidth(Words, 26.f) + 120.f;
		Fill(Rim, PX, PY, PlateW, 60.f);
		Fill(Slot, PX + 3.f, PY + 3.f, PlateW - 6.f, 54.f);
		Badge(Icon, PX + 36.f, PY + 30.f, 48.f);
		KeyChip(Key, Words, PX + 68.f, PY + 13.f);
		Button(Trigger, PX, PY, PlateW, 60.f);
		return PX + PlateW + 20.f;
	};
	const auto Tile = [this, Y](EClawIcon Icon, const FString& Words, float PX, float TileW)
	{
		Fill(Slot, PX, Y + 160.f, TileW, 64.f);
		Fill(Teal, PX, Y + 221.f, TileW, 3.f);
		Badge(Icon, PX + 40.f, Y + 191.f, 52.f);
		Label(Words, PX + 76.f, Y + 177.f, 28.f, Cream, 0.f, TileW - 92.f);
	};

	Fill(Night, 0.f, 0.f, ViewW, ViewH);
	const int32 Pennants = FMath::CeilToInt(ViewW / 96.f);
	const float PennantX = (ViewW - 96.f * Pennants) * .5f;
	Fill(Muted, 0.f, 20.f, ViewW, 4.f);
	for (int32 i = 0; i < Pennants; ++i)
	{
		const FLinearColor Cloth = FMath::Lerp(Solid, SeatTint[i % MostSeats], .55f);
		for (int32 Fold = 0; Fold < 6; ++Fold)
		{
			Fill(Cloth, PennantX + 96.f * i + 20.f + 4.5f * Fold, 24.f + 8.f * Fold, 56.f - 9.f * Fold, 8.f);
		}
	}
	const float Drift = static_cast<float>(FMath::Fmod(FPlatformTime::Seconds() * .35, 6.283185307179586));
	for (float SeaX = 0.f; SeaX < ViewW; SeaX += 32.f)
	{
		const float FarTop = ViewH - 104.f + 14.f * FMath::Sin(SeaX * .011f + Drift);
		const float NearTop = ViewH - 60.f + 10.f * FMath::Sin(SeaX * .017f - Drift);
		Fill(FarSea, SeaX, FarTop, 32.f, ViewH - FarTop);
		Fill(DeepTeal, SeaX, NearTop, 32.f, ViewH - NearTop);
	}
	if (Room.Update.Step != FClawUpdate::None)
	{
		DrawUpdate();
		return;
	}

	Panel(X, Y, W, H, Gold);
	Fill(Solid, X + 8.f, Y + 8.f, W - 16.f, H - 16.f);
	Fill(DeepTeal, X + 8.f, Y + 8.f, W - 16.f, 132.f);
	Fill(Gold, X + 8.f, Y + 140.f, W - 16.f, 6.f);
	for (int32 i = 0; i < Seats; ++i)
	{
		const float StripeW = (W - 16.f) / Seats;
		Fill(SeatTint[i], X + 8.f + StripeW * i, Y + 140.f, StripeW, 6.f);
	}
	Crest(X + 100.f, Y + 76.f, 44.f);

	FString Link(TEXT("Match l\u00E4dt ..."));
	if (bCut) { Link = TEXT("Verbindung verloren"); }
	else if (bLobby) { Link = Room.bHost ? HostLink(Room) : FString(TEXT("Verbunden")); }
	else if (bOpening) { Link = FString::Printf(TEXT("%s %d s"), Room.bHost ? TEXT("\u00D6ffnet ...") : bNoName ? TEXT("Sucht Adresse ...") : TEXT("Verbindet ..."), Elapsed()); }
	const FLinearColor LinkTint = bCut || (bLobby && Room.Link == TEXT("lost")) ? Alarm : bLobby && !bUnproven ? Teal : Gold;
	const float PillW = TextWidth(Link, 26.f) + 104.f, PillX = EdgeR - PillW;
	Fill(LinkTint, PillX, Y + 46.f, PillW, 56.f);
	Fill(Solid, PillX + 3.f, Y + 49.f, PillW - 6.f, 50.f);
	Badge(EClawIcon::Globe, PillX + 34.f, Y + 74.f, 44.f);
	Label(Link, PillX + 66.f, Y + 61.f, 26.f, Cream);
	Disc(EdgeR - 20.f, Y + 74.f, 6.f, LinkTint);
	Label(Room.bHost ? TEXT("Dein Online-Raum") : TEXT("Online-Raum"), X + 184.f, Y + 43.f, 62.f, Cream, 0.f, PillX - X - 208.f);

	const float TileW = (InW - 48.f) / 4.f, WideW = InW - TileW - 16.f;
	if (Room.bHost)
	{
		Tile(EClawIcon::Map, Setup.Text(FClawSetup::Map), L, TileW);
		Tile(EClawIcon::Rules, Setup.Text(FClawSetup::Rules) + (Memo.bTidePoints || (Memo.bTideByMap && Setup.ScoresTide()) ? TEXT(" · Flutpunkte") : TEXT("")), L + TileW + 16.f, TileW);
		Tile(EClawIcon::Cat, CatsText(Setup.Value[FClawSetup::Cats]), L + 2.f * (TileW + 16.f), TileW);
		if (bNextMap)
		{
			// As in the setup: the tile goes forward, the left arrow goes back.
			const float ArrowX = L + TileW - 96.f;
			Button(EKeys::Right, L, Y + 160.f, TileW, 64.f);
			Button(EKeys::Left, ArrowX, Y + 160.f, 48.f, 64.f);
			Label(TEXT("<"), ArrowX + 24.f, Y + 173.f, 34.f, Gold, .5f);
			Label(TEXT(">"), ArrowX + 72.f, Y + 173.f, 34.f, Gold, .5f);
		}
	}
	else if (Seats > 0)
	{
		// The map of a rematch is still open while everybody waits here, so the text names the condition.
		const float RuleW = Memo.bTavernBill ? WideW * .44f : 0.f;
		Tile(EClawIcon::Lock, Memo.bTidePoints ? TEXT("Letzte Flut entscheidet nach Katzen, dann LP.") : Memo.bTideByMap ? TEXT("Flutwertung nur in der Schaumschlacht.") : TEXT("Letzte Flut für alle ergibt Remis."), L, RuleW > 0.f ? WideW - RuleW - 16.f : WideW);
		if (RuleW > 0.f) { Tile(EClawIcon::Rules, TEXT("Die Zeche ist an, nur Hafenkneipe"), L + WideW - RuleW, RuleW); }
	}
	else { Tile(EClawIcon::Lock, TEXT("Beim Beitritt werden Einladung, Spielversion und freie Pl\u00E4tze gepr\u00FCft."), L, InW); }
	if (Seats > 0) { Tile(EClawIcon::People, FString::Printf(TEXT("%d von %d da"), Seats - Free, Seats), L + WideW + 16.f, TileW); }

	FString News = Room.Message;
	if (News.IsEmpty())
	{
		if (bLobby) { News = TEXT("Willkommen im Warteraum."); }
		else if (Room.State != FClawNet::Opening) { News = TEXT("Das Match wird vorbereitet ..."); }
		else if (Room.bHost) { News = TEXT("Der Raum wird ge\u00F6ffnet ..."); }
		else { News = TEXT("Die Verbindung zum Raum wird aufgebaut ..."); }
	}
	if (bUnproven) { News += TEXT(" Die Freigabe ist gestartet. Ob sie von außen erreichbar ist, zeigt erst der erste Gast."); }
	if (!Room.bHost && Memo.bTavernBill && !bCut) { News += TEXT(" Die Zeche: Wer ein Kr\u00FCgerl sprengt, zahlt danach mit LP."); }
	const float NewsW = InW - 116.f;
	const bool bOneLine = TextWidth(News, 28.f) <= NewsW;
	Fill(Slot, L, Y + 240.f, InW, 92.f);
	Fill(Gold, L, Y + 240.f, 6.f, 92.f);
	Badge(EClawIcon::Book, L + 48.f, Y + 286.f, 60.f);
	Paragraph(News, L + 92.f, Y + (bOneLine ? 271.f : 250.f), NewsW, 28.f, Cream);

	for (int32 i = 0; i < Cards; ++i)
	{
		const float CX = L + (CardW + 20.f) * (i % 2), CY = Y + 354.f + 168.f * (i / 2);
		const float TextX = CX + 172.f, TextW = CardW - 196.f;
		const bool bOpen = i < Seats, bTaken = bOpen && IsTaken(Room, i), bSelf = bOpen && i == Room.Seat;
		const float Rim = bSelf ? 5.f : 3.f;

		FString Title, Detail;
		EClawIcon DetailIcon = EClawIcon::Flag;
		FLinearColor DetailTint = Muted;
		if (bTaken) { Title = Room.Names[i]; }
		else { Title = bOpen ? TEXT("Wartet auf Mitspieler ...") : TEXT("Nicht im Spiel"); }
		if (!bOpen)
		{
			Detail = FString::Printf(TEXT("Raum f\u00FCr %d Spieler"), Seats);
			DetailIcon = EClawIcon::Lock;
		}
		else if (bSelf)
		{
			// The host refuses another simulation version before it assigns a seat.
			if (bCut) { Detail = TEXT("Du \u00B7 Verbindung unterbrochen"); }
			else { Detail = i == 0 ? TEXT("Du \u00B7 Gastgeber") : TEXT("Du \u00B7 gleiche Spielversion"); }
			DetailIcon = bCut ? EClawIcon::Warning : EClawIcon::Star;
			DetailTint = bCut ? Alarm : Gold;
		}
		else if (!bTaken)
		{
			Detail = Memo.Gone[i].IsEmpty() ? FString(TEXT("Frei")) : FString::Printf(TEXT("Frei \u00B7 zuletzt %s"), *Memo.Gone[i]);
			DetailIcon = EClawIcon::Clock;
		}
		else if (bCut) { Detail = TEXT("Zuletzt dabei"); }
		else
		{
			if (!bLobby) { Detail = TEXT("Dabei"); }
			else { Detail = i == 0 ? TEXT("Gastgeber \u00B7 verbunden") : TEXT("Verbunden \u00B7 gleiche Spielversion"); }
			DetailTint = Teal;
		}

		Fill(bSelf ? DetailTint : bTaken ? SeatTint[i] : Slot, CX - Rim, CY - Rim, CardW + Rim * 2.f, CardH + Rim * 2.f);
		Fill(bSelf ? DeepTeal : bTaken ? Slot : Solid, CX, CY, CardW, CardH);
		Fill(FMath::Lerp(Solid, SeatTint[i], bTaken ? 1.f : bOpen ? .14f : .04f), CX, CY, 148.f, CardH);
		Disc(CX + 74.f, CY + 74.f, 63.f, FMath::Lerp(Solid, SeatTint[i], bTaken ? .22f : .04f));
		Ring(CX + 74.f, CY + 74.f, 63.f, bTaken ? Cream : bOpen ? Muted : Slot, bTaken ? 5.f : 3.f);
		if (bTaken) { Badge(EClawIcon::Teams, CX + 74.f, CY + 74.f, 104.f); }
		else { Badge(bOpen ? EClawIcon::People : EClawIcon::Lock, CX + 74.f, CY + 74.f, 66.f, .45f); }
		Label(FString::Printf(TEXT("Platz %d \u00B7 %s"), i + 1, SeatColour[i]), TextX, CY + 10.f, 22.f, bTaken ? Cream : Muted, 0.f, TextW);
		Label(Title, TextX, CY + 35.f, 36.f, bTaken ? Cream : Muted, 0.f, TextW);
		Fill(bTaken ? SeatTint[i] : Slot, TextX, CY + 80.f, TextW, 4.f);
		Badge(DetailIcon, TextX + 21.f, CY + 114.f, 42.f, bTaken ? 1.f : .6f);
		Label(Detail, TextX + 54.f, CY + 100.f, 28.f, DetailTint, 0.f, TextW - 54.f);
	}

	FString Status = Room.Flash;
	EClawIcon StatusIcon = EClawIcon::Bolt;
	if (bCut)
	{
		Status = FString::Printf(TEXT("Bitte das Spiel offen lassen, die R\u00FCckkehr l\u00E4uft automatisch. Noch etwa %d Sekunden."), FMath::Max(0, RejoinLimit - Elapsed()));
		StatusIcon = EClawIcon::Warning;
	}
	else if (Status.IsEmpty())
	{
		StatusIcon = EClawIcon::Clock;
		if (bOpening)
		{
			const int32 Rest = Room.Left > 0 ? Room.Left : Room.bHost ? OpenLimit : JoinLimit;
			Status = Room.bHost
				? FString::Printf(TEXT("Das kann noch bis zu %d Sekunden dauern. Danach bekommst du die Einladung."), Rest)
				: bNoName ? FString::Printf(TEXT("Neue Räume brauchen im DNS manchmal etwas länger. Gesucht wird noch bis zu %d Sekunden."), Rest)
				: FString::Printf(TEXT("Der Raum wird noch bis zu %d Sekunden lang gesucht."), Rest);
		}
		else if (!bLobby) { Status = TEXT("Das kann einen Moment dauern."); }
		else if (Revenge.bAgree)
		{
			Status = TEXT("Mit F5 oder einem Klick bist du dabei.");
			StatusIcon = EClawIcon::Restart;
		}
		else if (Room.bHost && !Room.bReady && Free == 0)
		{
			Status = StartLock(Room);
			StatusIcon = EClawIcon::Clock;
		}
		else if (!Room.bHost)
		{
			// A guest does not learn who else has agreed, so a rematch promises nothing about the start.
			if (Free > 0) { Status = FString::Printf(TEXT("Noch %d frei. Der Gastgeber kann einladen oder den Raum verkleinern."), Free); }
			else if (Revenge.Rounds > 0) { Status = TEXT("Du bist dabei. Gestartet wird, sobald alle zugesagt haben."); }
			else { Status = TEXT("Alle Pl\u00E4tze sind besetzt. Der Gastgeber startet, sobald alle bereit sind."); }
		}
		else if (Room.bReady)
		{
			Status = TEXT("Alle Pl\u00E4tze sind besetzt. Klicke auf \u201EMatch starten\u201C oder dr\u00FCcke Enter.");
			StatusIcon = EClawIcon::Play;
		}
		else
		{
			Status = Memo.bCopied
				? FString::Printf(TEXT("Noch %d frei. Dieselbe Einladung gilt f\u00FCr alle G\u00E4ste, F9 kopiert sie noch einmal."), Free)
				: FString::Printf(TEXT("Noch %d frei. Einladung kopieren und den Code privat teilen. G\u00E4ste brauchen kein Tailscale."), Free);
			StatusIcon = EClawIcon::Invite;
		}
	}
	const FLinearColor StatusTint = bCut ? Alarm : Room.Flash.IsEmpty() ? Teal : Gold;
	const float StatusY = Y + 354.f + 168.f * Decks, KeyY = StatusY + 74.f;
	Fill(Slot, L, StatusY, InW, 56.f);
	Fill(StatusTint, L, StatusY, 6.f, 56.f);
	Badge(StatusIcon, L + 40.f, StatusY + 28.f, 44.f);
	if (bLobby && !bCut && Room.Left > 0) { Status = FString::Printf(TEXT("Noch %d s · %s"), Room.Left, *Status); }
	Label(Status, L + 76.f, StatusY + 14.f, 28.f, StatusTint, 0.f, InW - 100.f);

	float NextX = L;
	if (bLobby && Room.bHost)
	{
		NextX = Plate(EClawIcon::Invite, EKeys::F9, TEXT("F9"), TEXT("Einladung kopieren"), NextX, KeyY, Room.bReady ? Teal : Gold);
		if (Room.bReady) { NextX = Plate(EClawIcon::Play, EKeys::Enter, TEXT("Enter"), TEXT("Match starten"), NextX, KeyY, Gold); }
		else if (Room.CompactSeats == 2 || Room.CompactSeats == 3)
		{
			NextX = Plate(EClawIcon::People, EKeys::R, TEXT("R"), Room.CompactSeats == 2 ? TEXT("Auf 2 verkleinern") : TEXT("Auf 3 verkleinern"), NextX, KeyY, Gold);
		}
		else
		{
			// A click explains the lock, exactly like Enter does.
			const FString Locked = Free > 0 ? FString::Printf(TEXT("Match starten \u00B7 noch %d frei"), Free)
				: FString(MissesConsent(Room) ? TEXT("Match starten \u00B7 Zusage fehlt") : TEXT("Match starten \u00B7 bitte warten"));
			const float LockedW = TextWidth(Locked, 26.f) + 92.f;
			Fill(Slot, NextX, KeyY, LockedW, 60.f);
			Badge(EClawIcon::Lock, NextX + 36.f, KeyY + 30.f, 46.f);
			Label(Locked, NextX + 68.f, KeyY + 17.f, 26.f, Muted);
			Button(EKeys::Enter, NextX, KeyY, LockedW, 60.f);
			NextX += LockedW + 20.f;
		}
	}
	if (bNextMap) { NextX = Plate(EClawIcon::Map, EKeys::Right, TEXT("Pfeile"), TEXT("Karte"), NextX, KeyY, Teal); }
	if (bLobby && Revenge.bAgree) { NextX = Plate(EClawIcon::Restart, EKeys::F5, TEXT("F5"), TEXT("Bin dabei"), NextX, KeyY, Gold); }
	Plate(EClawIcon::Exit, EKeys::F10, TEXT("F10"), bOpening ? TEXT("Abbrechen") : TEXT("Verlassen"), NextX, KeyY, Muted);
	if (Room.bAskLeave || Memo.TrimAsk > 0) { DrawAskLeave(); }
}

void AClawHUD::DrawOnline()
{
	using namespace ClawLobbyUi;
	if (Room.State == FClawNet::Play && (bOver || !bArsenal))
	{
		const float X = 24.f, Y = 20.f, W = FClawMission::PanelW;
		const bool bTurn = Room.bMine && !bOver;
		Panel(X, Y, W, 68.f, bTurn ? Gold : Teal);
		Badge(bOver ? EClawIcon::FlagEnd : bTurn ? EClawIcon::Target : EClawIcon::Eye, X + 38.f, Y + 34.f, 48.f);
		Label(bOver ? TEXT("Online \u00B7 Match beendet") : bTurn ? TEXT("Online \u00B7 Du bist am Zug") : TEXT("Online \u00B7 Du schaust zu"),
			X + 70.f, Y + 8.f, 26.f, bTurn ? Gold : Cream, 0.f, W - 84.f);
		if (Teams.IsValidIndex(Room.Seat))
		{
			Fill(Teams[Room.Seat].Color, X + 5.f, Y + 12.f, 6.f, 44.f);
			const bool bSending = bOver && Room.bSending;
			Label(bSending ? FString(TEXT("Ergebnis wird noch \u00FCbertragen ...")) : FString::Printf(TEXT("Dein Team: %s"), *Teams[Room.Seat].Name),
				X + 70.f, Y + 38.f, 22.f, bSending ? Gold : Muted, 0.f, W - 84.f);
		}
		if (Problem.IsEmpty() && !Room.Flash.IsEmpty()) { Toast(Room.Flash, 178.f, Teal); }
		// One line below. During the match it ends where the space reserved for this corner ends.
		const FClawRematch Revenge = RematchOf(*this);
		const bool bKey = Room.bHost && (!bOver || (Revenge.bOpen && !Revenge.bAsked));
		const TCHAR* Offer = nullptr;
		if (bKey && !Revenge.bKept) { Offer = TEXT("Revanche? Raum offen halten"); }
		else if (bKey) { Offer = bOver ? TEXT("Revanche: alle in die Lobby holen") : TEXT("Revanche geplant, Raum bleibt offen"); }
		else if (Room.bHost) { Offer = Revenge.bOpen ? TEXT("Revanche wird vorbereitet ...") : TEXT("Raum geschlossen. Keine Revanche mehr."); }
		else if (bOver) { Offer = Revenge.bOpen ? TEXT("Eine Revanche startet der Gastgeber.") : TEXT("Der Raum ist geschlossen."); }
		if (Offer)
		{
			const float LineY = Y + 70.f, LineH = bOver ? 48.f : 34.f, TextX = bKey ? X + 56.f : X + 14.f;
			Fill(Night, X, LineY, W, LineH);
			Fill(Revenge.bKept ? Gold : Teal, X, LineY, 4.f, LineH);
			if (bKey)
			{
				Fill(DeepTeal, X + 10.f, LineY + (LineH - 26.f) * .5f, 38.f, 26.f);
				Label(TEXT("F5"), X + 29.f, LineY + LineH * .5f - 11.f, 20.f, Gold, .5f);
				// On the own turn the mouse belongs to the cat, the key works all the same.
				if (!bTurn) { Button(EKeys::F5, X, LineY, W, LineH); }
			}
			const bool bCanClose = bOver && bKey && Revenge.bKept;
			const FString Action = bCanClose ? FString::Printf(TEXT("Zur Lobby · noch %d s"), Room.Left) : FString(Offer);
			Label(Action, TextX, LineY + LineH * .5f - 12.f, 22.f, bKey ? Cream : Muted, 0.f, X + W - TextX - 12.f);
			if (bCanClose)
			{
				Fill(Night, X, LineY + LineH + 2.f, W, 40.f);
				Label(TEXT("Entf · Raum schließen"), TextX, LineY + LineH + 10.f, 22.f, Muted);
				Button(EKeys::Delete, X, LineY + LineH + 2.f, W, 40.f);
			}
		}
	}
	if (Room.bAskLeave)
	{
		DrawAskLeave();
		return;
	}
	if (Room.State != FClawNet::Hold) { return; }
	BlockMenu(EClawLayer::Hold);
	const bool bCut = LineCut(Room);
	const FLinearColor Accent = bCut ? Alarm : Gold;
	const float HoldW = 1080.f, HoldH = 468.f, HoldX = (ViewW - HoldW) * .5f, HoldY = (ViewH - HoldH) * .5f;
	const float HoldL = HoldX + 48.f, HoldIn = HoldW - 96.f, LeaveY = HoldY + 384.f;
	Fill(Shade, 0.f, 0.f, ViewW, ViewH);
	Panel(HoldX, HoldY, HoldW, HoldH, Accent);
	Fill(Solid, HoldX + 8.f, HoldY + 8.f, HoldW - 16.f, HoldH - 16.f);
	Fill(DeepTeal, HoldX + 8.f, HoldY + 8.f, HoldW - 16.f, 112.f);
	Fill(Accent, HoldX + 8.f, HoldY + 120.f, HoldW - 16.f, 4.f);
	Disc(HoldX + 92.f, HoldY + 64.f, 46.f, Solid);
	Ring(HoldX + 92.f, HoldY + 64.f, 46.f, Accent, 4.f);
	Badge(bCut ? EClawIcon::Warning : EClawIcon::Pause, HoldX + 92.f, HoldY + 64.f, 68.f);
	Label(bCut ? TEXT("Verbindung unterbrochen") : TEXT("Match angehalten"), HoldX + 160.f, HoldY + 35.f, 56.f, Cream, 0.f, HoldW - 312.f);
	Kitty(0, 0, 0, 0, HoldX + HoldW - 84.f, HoldY + 64.f, 94.f);

	// The room does not say whether the other side is still loading, slow or gone.
	FString Reason = Room.Message.IsEmpty() ? FString(TEXT("Das Match geht weiter, sobald die Verbindung wieder steht.")) : Room.Message;
	if (bCut) { Reason += TEXT(" Bitte das Spiel offen lassen. Dein Platz in dieser Partie wird nicht neu vergeben."); }
	else { Reason += FString::Printf(TEXT(" Das kann am Laden oder an der Verbindung liegen. Nach einem Abbruch bleiben %d Sekunden f\u00FCr die R\u00FCckkehr, sonst endet die Partie."), RejoinLimit); }
	Fill(Slot, HoldL, HoldY + 144.f, HoldIn, 124.f);
	Fill(Accent, HoldL, HoldY + 144.f, 8.f, 124.f);
	Badge(EClawIcon::Clock, HoldL + 48.f, HoldY + 206.f, 58.f);
	Paragraph(Reason, HoldL + 88.f, HoldY + 154.f, HoldIn - 112.f, 28.f, Cream);

	const int32 Chips = FMath::Min(Room.Names.Num(), MostSeats);
	const float ChipW = (HoldIn - 12.f * (Chips - 1)) / FMath::Max(1, Chips), ChipY = HoldY + 286.f;
	for (int32 i = 0; i < Chips; ++i)
	{
		const float ChipX = HoldL + (ChipW + 12.f) * i;
		const bool bSelf = i == Room.Seat, bMissing = bCut ? bSelf : IsAwaited(Room, i);
		FString Detail = FString::Printf(TEXT("Platz %d"), i + 1);
		if (bMissing) { Detail = bSelf ? TEXT("Du \u00B7 getrennt") : TEXT("Wird erwartet"); }
		else if (bSelf) { Detail = TEXT("Du"); }
		else if (i == 0) { Detail = TEXT("Gastgeber"); }
		if (bMissing) { Fill(Accent, ChipX - 3.f, ChipY - 3.f, ChipW + 6.f, 70.f); }
		Fill(Slot, ChipX, ChipY, ChipW, 64.f);
		Fill(SeatTint[i], ChipX, ChipY, 8.f, 64.f);
		Label(Room.Names[i], ChipX + 20.f, ChipY + 5.f, 27.f, Cream, 0.f, ChipW - 30.f);
		Label(Detail, ChipX + 20.f, ChipY + 36.f, 21.f, bMissing ? Accent : Muted, 0.f, ChipW - 30.f);
	}

	const int32 Waited = Elapsed();
	const FString Timer = bCut ? FString::Printf(TEXT("Noch etwa %d s"), FMath::Max(0, RejoinLimit - Waited))
		: FString::Printf(TEXT("Angehalten seit %d:%02d"), Waited / 60, Waited % 60);
	Label(Timer, HoldL + HoldIn, LeaveY + 14.f, 30.f, Accent, 1.f);

	const FString LeaveKey(TEXT("F10")), LeaveText(TEXT("Verlassen"));
	const float LeaveW = TextWidth(LeaveKey, 26.f) + TextWidth(LeaveText, 26.f) + 120.f;
	Fill(Muted, HoldL, LeaveY, LeaveW, 60.f);
	Fill(Slot, HoldL + 3.f, LeaveY + 3.f, LeaveW - 6.f, 54.f);
	Badge(EClawIcon::Exit, HoldL + 36.f, LeaveY + 30.f, 48.f);
	KeyChip(LeaveKey, LeaveText, HoldL + 68.f, LeaveY + 13.f);
	Button(EKeys::F10, HoldL, LeaveY, LeaveW, 60.f);
}
