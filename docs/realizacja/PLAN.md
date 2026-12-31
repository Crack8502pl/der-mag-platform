# Moduł „Realizacja” – PLAN

Docelowa ścieżka: `docs/realizacja/PLAN.md`. Zadania: `docs/realizacja/zadania/R-XX.md`. Wspólne zasady:
`docs/realizacja/zadania/WSPOLNE.md`.


## Cel
Zastąpić zaślepkę `frontend/src/components/modules/RealizationPage.tsx` działającym modułem: zlecenia z kontraktu,
harmonogram brygad, postęp (%), rozliczenie materiałów i robocizny, odbiór przez audyt zdjęć, protokół PDF,
integracja z Dokumentami, raport końcowy, historia. Ekran technika działa także bez internetu (bufor PWA).

## Rozpoznanie (commit ab1df3f9)
Graf kodu: `D:\repo\der-mag-platform\graphify-out\graph.json` + `GRAPH_REPORT.md` (zbudowany na HEAD; wnioski sprawdzone w kodzie).

| Funkcja | Jest | Brakuje | Ryzyko |
|---|---|---|---|
| 1 Zlecenia z kontraktu | `Task.contractId`, `Contract` | encja zlecenia, API, lista | – |
| 2 Harmonogram brygad | `Brigade`, `BrigadeMember`, `Task.brigadeId`, `Task.planned_*` (typ `date`) | wpisy z godzinami, ekran | nakładanie terminów brygady |
| 3 % ukończenia | `TaskActivity.isCompleted` | reguła; szablony czynności bez API zapisu i bez danych; kreatory kontraktu i podsystemu nie kopiują czynności | zadania bez czynności |
| 4 Materiały, robocizna | `TaskMaterial.planned/usedQuantity` | robocizna (brak w repo), korekty | podwójna edycja `usedQuantity` (Tabela BOM w formularzu) |
| 5 Odbiór | `QualityPhoto` + `PhotoService` (EXIF, sharp), PDF (pdf-lib + Noto Sans), `FunctionGroupService.activeMembers` | audyt zdjęć, 3 strony, protokół | podrabialny EXIF |
| 6 Zdjęcia, Dokumenty | `quality_photos.task_id/activity_id`, `documents.task_id` | podpięcie | moduł „Zdjęcia” używa innej tabeli (`photos`) |
| 7 Raport | pdf-lib, Noto Sans | składanie | – |
| 8 Historia | `audit_logs` (INSERT), `DomainEventBus.afterCommit` | zdarzenia, ekran | W6a przebuduje `audit_logs` – używamy tylko `event_type, user_id, details, created_at` |

**Task czy SubsystemTask.** `Task` (`tasks`) ma kontrakt, brygadę, materiały, czynności, zdjęcia, dokumenty i jest
przedmiotem procesów (`subject_type='TASK'`). `SubsystemTask` (`subsystem_tasks`) to ścieżka logistyczna
(BOM → kompletacja → prefabrykacja), łączona z `Task` po `taskNumber`. **Realizacja opiera się na `Task`.**
`SubsystemTask` służy do oceny gotowości i po odbiorze dostaje status `DEPLOYED`.

Ustalenia z kodu:
- `READY_FOR_DEPLOYMENT` nie jest nigdzie ustawiany w `SubsystemTask`. Koniec prefabrykacji daje `PREFABRICATION_COMPLETED`
  (`PrefabricationService.ts:281`), a statusy zmieniają się dla całego podsystemu naraz (`updateStatusForSubsystem`).
- `TaskSyncService` ustawia `Task.status='completed'` już po kompletacji i połyka błędy. Gotowości nie oceniamy po
  `Task.status`; skutki synchronizacji sprawdzamy sami (R-57).
- `modules/workflow` pozwala na jeden aktywny etap na realizację (`uq_workflow_step_runs_active`), więc równoległe
  akceptacje trzech stron są w nim niemożliwe. Odbiór ma własne tabele; reguły „kto może” jak w W5a, oparte na funkcjach.
- `ActivityController.completeActivity` i `/api/photos/upload` nie sprawdzają uprawnień. Nie zmieniamy ich (poza zakresem);
  moduł ma własne endpointy z regułami.
- Kreator kontraktu przy braku typu po kodzie wpisuje `taskTypeId = 1`. Typ systemu bierzemy z `Subsystem.systemType`,
  a `TaskType.code` tylko, gdy zadanie nie ma podsystemu.
- Etap 2 rezerwuje R18–R23, `/my-steps` (W4b), `AuditLogService` i oś czasu realizacji procesu (W6a). Nie wchodzimy w nie.

## Decyzje (uzgodnione z użytkownikiem)

| Temat | Decyzja |
|---|---|
| Zlecenie | Encja `realization_orders` (jeden kontrakt) grupuje wiele `Task` przez `realization_order_tasks`. Zadanie najwyżej w jednym zleceniu (status ≠ REMOVED). Numer `RZ-RRRR-NNNNN`. |
| Wykluczenia | `KOMPLETACJA_WYSYLKI`, `KOMPLETACJA_SZAF` (pomocnicze) nie trafiają do zlecenia. Typ systemu z `excluded=true` (domyślnie SERWIS) też nie. Zadanie z innego kontraktu – nie. |
| Gotowość | Jedna funkcja `computeReadiness` (R-07, zmiany R-13a), test dla każdego przypadku, ekran pokazuje braki. Wymaga prefabrykacji → `SubsystemTask` ∈ {PREFABRICATION_COMPLETED, READY_FOR_DEPLOYMENT, DEPLOYED, VERIFIED}; nie wymaga → od COMPLETION_COMPLETED w górę. Brak `SubsystemTask` → „bez logistyki”: można dodać i planować, start po akceptacji (kilka zadań, jeden powód). Niegotowe można zaakceptować z powodem. `NO_LOGISTICS` ważne tylko bez `SubsystemTask`, `OVERRIDE` tylko z nim. CANCELLED blokuje zawsze. Niezakończona kompletacja szafy lub wysyłka → ostrzeżenie. |
| Braki z magazynu (D-1) | Niezaakceptowany brak blokuje gotowość (także mimo wcześniejszej akceptacji) do czasu akceptacji przez menedżera zlecającego (P-1) lub dział techniczny (funkcja `TECHNICAL_REVIEW`). Zamiennik opcjonalny. Bez zamiennika brak trzeba uzupełnić na obiekcie; bez potwierdzenia uzupełnienia nie powstaje protokół odbioru. Zadanie bez kompletacji można zaakceptować; adnotacja o braku jest widoczna przy zadaniu we wszystkich statusach, także dla brygady. |
| Anulowanie (D-2) | Wpisy harmonogramu anulowanego zlecenia i usuniętego zadania zostają w historii; nie liczą się do konfliktów ani planu brygady. |
| Anulowane w logistyce (D-3) | Zadania ze `SubsystemTask` = CANCELLED nie dodajemy do zlecenia i nie pokazujemy wśród dostępnych. |
| Brygady (D-4, D-5) | Dane brygad z istniejącego modułu brygad. Brygady z wpisami w harmonogramie nie usuwamy, tylko dezaktywujemy; jej wpisy są w trybie archiwum (tylko odczyt). |
| Widoczność (D-6) | Pracownik widzi tylko zlecenia brygady z okresu i dni, w których do niej należy (sekcja „Widoczność dla pracownika”). |
| Przełącznik prefabrykacji | Na typie systemu (`SystemType`, 13 kodów), tabela `realization_type_settings`, edycja w UI. |
| Wartości domyślne | Prefabrykacja TAK: SMOKIP_A, SMOKIP_B, SMW, SDIP, LAN, SKD, CCTV; NIE: SSWIN, SSP, SUG, ZASILANIE, OTK. Liniowe (bez progu GPS): OTK, LAN. Próg pozostałych 200 m. SERWIS wyłączony. |
| % ukończenia | Zadanie = ukończone czynności / wszystkie; ACCEPTED = 100; bez czynności = 0 i „brak listy czynności”; nigdy dzielenie przez zero. Zlecenie = średnia zadań bez REMOVED. Bez ręcznego wpisu. Dodanie zadania do zlecenia uzupełnia brakujące czynności z `ActivityTemplate`, bez duplikatów. Szablony edytowalne w UI. Czynność z wymaganym zdjęciem nie da się odhaczyć bez zdjęcia. |
| Odbiór | Audyt zdjęć przypiętych do czynności. Zapisujemy osobno: GPS i datę z EXIF, pozycję i czas telefonu, czas serwera. Brak GPS lub za duża odległość → „do decyzji audytora” z uzasadnieniem, nigdy automatyczne odrzucenie. Liniowe: odległość od punktu zadania, zawsze decyzja audytora; zapis odległości i decyzji. |
| Strony odbioru | QA = funkcja `REALIZATION_QA`; Dział techniczny = istniejąca `TECHNICAL_REVIEW`; Kierownik = funkcja `SITE_MANAGERS` albo `Contract.projectManagerId`. Wystarczy 1 osoba na stronę. Równolegle. Odrzucenie z powodem wraca do technika. W nowej rundzie akceptacja strony zostaje tylko, gdy po jej dacie nie zmieniono zdjęć ani czynności (R-55). Jedna osoba nie akceptuje za dwie strony ani własnych zdjęć lub godzin. Admin bez wyjątku. Brak uprawnionej osoby → ekran to pokazuje. Przypisania w istniejącym ekranie funkcji. |
| Protokół | PDF po komplecie akceptacji, zablokowany (wyzwalacz bazy), zapisany jako `Document` (`category='protocol'`). Skan od klienta: istniejący upload dokumentów do zadania, nie blokuje odbioru. |
| Statusy po realizacji | Pierwsza czynność, zdjęcie lub wpis godzin w gotowym zadaniu → `realizationStartedAt` (tylko gdy puste). Komplet akceptacji → `SubsystemTask.status = DEPLOYED` przez `SubsystemTaskService.updateStatus`; nigdy cofnięcie (DEPLOYED, VERIFIED, CANCELLED bez zmian); `realizationCompletedAt` tylko gdy puste. Bez `SubsystemTask` → status realizacji + `Task.status='completed'`. Błąd synchronizacji jest zapisany, widoczny, do ponowienia. Typy kolumn bez zmian. |
| Robocizna | Pracownik wpisuje początek i koniec (wiele wpisów; przez północ dozwolone; max 24 h), opcjonalnie przerwę i dojazd w minutach. Brak nakładania się wpisów jednej osoby. Wpis nigdy nie jest nadpisywany; korekta = nowy rekord z powodem, przez osobę z `realization.verifyTime`, nie własnych wpisów. Pracownik widzi korekty i komentuje. Rozliczenie: zweryfikowane, a gdy brak – deklarowane z oznaczeniem „niezweryfikowane”. |
| Na później | Porównanie godzin z czasem i GPS zdjęć – tylko dane (już zapisywane), bez implementacji. |
| Offline | Ekran technika (moje zadania, czynności, zdjęcia, godziny) jako bufor do odzyskania sieci (etap 5). Planowanie, odbiór, raport tylko online. |
| serwis.dermag.lan | Poza zakresem; lista zleceń pokazuje informację, że integracja będzie później. |
| Moduł „Zdjęcia” | Bez zmian (tabela `photos`). Zdjęcia realizacji są w `quality_photos`, widoczne w module Realizacja. |

## Model danych (nowe tabele; wszystkie daty TIMESTAMPTZ)
- Migracja A `20261230_create_realization_orders.ts` (`CreateRealizationOrders1798632000000`, R-01):
  `realization_orders`, `realization_order_tasks`, `realization_type_settings` (+13 wierszy), sekwencja
  `realization_order_seq`, uprawnienia ról, funkcje `REALIZATION_QA`, `SITE_MANAGERS`, `TECHNICAL_REVIEW` (jeśli brak).
- Migracja B `20261230_create_realization_shortages.ts` (`CreateRealizationShortages1798632000004`, R-13b):
  `realization_shortages` (akceptacja braku, zamiennik, potwierdzenie uzupełnienia).
- Migracja C `20261230_create_realization_schedule.ts` (`CreateRealizationSchedule1798632000001`, R-25):
  `realization_schedule_entries`.
- Migracja D `20261230_create_realization_field_work.ts` (`CreateRealizationFieldWork1798632000002`, R-29):
  `realization_photo_checks`, `realization_time_entries`, `realization_time_corrections`, `realization_time_comments`.
- Migracja G `20261230_create_realization_acceptance.ts` (`CreateRealizationAcceptance1798632000003`, R-53):
  `realization_acceptance_rounds`, `realization_acceptance_decisions`, `realization_protocols` (+ wyzwalacz blokady),
  kolumna `realization_order_tasks.protocol_error`.
Pełne definicje kolumn są w zadaniach migracji.

## API (`/api/realization`)
| Metoda i ścieżka | Uprawnienie | Zadanie |
|---|---|---|
| GET `/orders?contractId&status`, POST `/orders`, GET/PUT `/orders/:id`, POST `/orders/:id/cancel` | read / plan | R-10 |
| GET `/contracts/:contractId/available-tasks`, POST `/orders/:id/tasks`, POST `/order-tasks/:id/remove`, POST `/order-tasks/:id/sync-activities` | plan | R-17 |
| POST `/order-tasks/release` (akceptacja), POST `/order-tasks/:id/shortages/:completionItemId/supplement` | zalogowany; serwis sprawdza, kto może (D-1, P-1, P-2, P-4) | R-17 |
| GET `/settings/types`, PUT `/settings/types/:systemType` | read / settings | R-20 |
| GET `/settings/activity-templates?taskTypeId`, POST, PUT `/:id`, POST `/:id/deactivate`, POST `/reorder`, GET `/settings/coverage` | read / settings | R-21 |
| GET/POST `/orders/:id/schedule`, PUT `/schedule/:id`, POST `/schedule/:id/delete` | read / plan | R-27 |
| GET `/schedule?brigadeId&from&to`, GET `/schedule/brigades` (aktywne brygady: id, kod, nazwa) | read / plan | R-27 |
| GET `/field/my-tasks`, GET `/field/order-tasks/:id`, POST `/field/activities/:activityId/complete`, POST `/field/order-tasks/:id/photos`, POST `/field/order-tasks/:id/time-entries`, GET `/field/time-entries/mine` | execute | R-39 |
| GET `/photos/:qualityPhotoId/thumbnail`, GET `/photos/:qualityPhotoId/file` | read lub członek strony odbioru | R-39 |
| POST `/time-entries/:id/corrections` | verifyTime | R-39 |
| POST `/time-entries/:id/comments` | execute (tylko właściciel wpisu) | R-39 |
| GET `/orders/:id/settlement`, PUT `/order-tasks/:id/materials/:materialId` | read / execute | R-50 |
| POST `/order-tasks/:id/submit` | execute | R-59 |
| GET `/acceptance/queue`, GET `/acceptance/order-tasks/:id`, POST `/acceptance/photo-checks/:id/review`, POST `/acceptance/order-tasks/:id/decide` | zalogowany; serwis sprawdza strony | R-59 |
| POST `/order-tasks/:id/retry-effects`, GET `/order-tasks/:id/protocol` | plan / read lub strona | R-59 |
| GET `/orders/:id/history` | read | R-63 |
| GET `/orders/:id/report` (PDF) | report | R-64 |

## Ekrany (wszystkie działają na telefonie)
- `/realization` – lista zleceń, filtr kontraktu i statusu, „Nowe zlecenie”, skróty „Moje zadania”, „Do odbioru”,
  „Ustawienia”; informacja o przyszłej integracji ze starym portalem.
- `/realization/orders/:id` – zakładki: Zadania, Harmonogram, Rozliczenie, Odbiór, Historia, Raport.
- `/realization/field`, `/realization/field/:orderTaskId` – ekran technika (offline).
- `/realization/acceptance`, `/realization/acceptance/:orderTaskId` – audyt zdjęć i decyzje stron.
- `/realization/settings` – typy systemów i szablony czynności.
- Strona kontraktu – przycisk „Realizacja” → `/realization?contractId=…`.

## Uprawnienia – wartości domyślne (migracja A + DatabaseSeeder)
| Rola | realization |
|---|---|
| admin | `all` (bez zmian) |
| management_board | read, report |
| manager | read, plan, verifyTime, settings, report |
| coordinator | read, plan, report |
| worker | read, execute |
| viewer | read |
Funkcje `REALIZATION_QA`, `SITE_MANAGERS`, `TECHNICAL_REVIEW`: `{"realization":{"read":true,"verifyTime":true}}`.
`TECHNICAL_REVIEW` należy do Etapu 2: migracja A tylko dopisuje jej te dwie akcje (zakłada ją, jeśli brak), inne uprawnienia zostają.
Endpointy odbioru sprawdzają członkostwo w funkcji, nie `read`.
`down` migracji A zdejmuje tylko akcje dodane przez `up` (szczegóły w R-01).

## Widoczność dla pracownika (D-6)
- Ograniczony jest aktor z `realization.execute`, bez `realization.plan` i bez `all` (P-8). Funkcja `isBrigadeRestricted` (R-13a).
- Zlecenie (i zadanie) widać tylko, gdy istnieje nieusunięty wpis harmonogramu brygady B (dla całego zlecenia albo tego
  zadania) i co najmniej jeden dzień wpisu D, w którym użytkownik należy do B: `active`, `valid_from <= D`,
  `valid_to` puste lub `>= D`, dzień tygodnia D (1=pon … 7=ndz) w `workDays`. Dni liczone w strefie `Europe/Warsaw`.
  Brygada musi być aktywna (P-11).
- Kolumny w bazie: `valid_from`, `valid_to`, `"workDays"` (z cudzysłowem, jak w encji `BrigadeMember`).
- Do czasu R-27 (brak tabeli harmonogramu) ograniczony aktor dostaje pustą listę i 404 (R-17).
- Brak dostępu do zlecenia = 404 „Zlecenie nie istnieje.”.

## Pytania otwarte (nie zgadywać; zadanie z takim punktem stoi do odpowiedzi)
| Nr | Pytanie | Dotyczy |
|---|---|---|
| P-1 | Kto to „menedżer zlecający”: kierownik projektu kontraktu (`Contract.projectManagerId`), autor zlecenia realizacji, funkcja `SITE_MANAGERS`, czy ktoś inny? | R-15 |
| P-2 | Kto potwierdza uzupełnienie braku na obiekcie (brygada, menedżer, dział techniczny)? Czy każdą pozycję osobno? | R-15, R-17, R-19 |
| P-3 | Kto i kiedy wpisuje zamiennik; wystarczy tekst, czy pozycja z magazynu? Tymczasowo: tekst podawany przy akceptacji. | R-13b, R-15, R-19 |
| P-4 | Czy „zadanie bez kompletacji” (bez logistyki albo z niezakończoną kompletacją, bez zgłoszonego braku) akceptują te same osoby co brak? Dziś PLAN: kierownik z `plan`. | R-15, R-17, R-19 |
| P-5 | Czy admin (`all`) może akceptować braki? | R-15 |
| P-6 | Czy blokada braku ma działać też w modułach kompletacji/prefabrykacji? Dziś `completion.decideContinue` puszcza częściową kompletację dalej. Obecnie poza zakresem. | – |
| P-7 | Zlecenie kompletacji jest jedno na podsystem i ma pozycje z materiałów tylko pierwszego zadania (`CompletionService.ts:186`), a stary BOM nie ma powiązania z zadaniem. Jak przypisać brak do zadania w tych przypadkach? | R-15 |
| P-8 | Czy „pracownik” to `execute` bez `plan`? Co z rolą `viewer` i z pracownikiem należącym do funkcji odbioru lub `TECHNICAL_REVIEW`? | R-13a, R-17, R-27 |
| P-9 | `tasks.brigade_id` nie ma okresu ani dni. Czy nadal daje dostęp? | R-34 |
| P-10 | Czy do pracy (czynność, zdjęcie, godziny) dzisiejszy dzień musi być w `workDays`? Uwaga na późną wysyłkę z bufora offline. | R-34 |
| P-11 | Czy członek zdezaktywowanej brygady ma widzieć jej zlecenia archiwalne? Tymczasowo: nie. | R-27 |
| P-12 | Usunięcie członka brygady kasuje wiersz (`BrigadeService.removeMember`), więc ginie też historia okresu. Zaakceptować? | R-27 |
| P-13 | Brak bez potwierdzonego uzupełnienia blokuje tylko protokół (tak opisano), czy też zgłoszenie do odbioru i decyzje stron? | R-56, R-58 |

## Zdarzenia (DomainEventBus) = typy wpisów audytu
Lista w `contracts.ts` (R-03): ORDER_CREATED, ORDER_UPDATED, ORDER_CANCELLED, ORDER_COMPLETED, TASKS_ADDED, TASK_REMOVED,
TASKS_RELEASED, ACTIVITIES_SYNCED, TASK_STARTED, ACTIVITY_COMPLETED, PHOTO_ADDED, PHOTO_REVIEWED, TIME_ENTRY_ADDED,
TIME_ENTRY_CORRECTED, TIME_ENTRY_COMMENTED, MATERIAL_UPDATED, SCHEDULE_CHANGED, SETTINGS_CHANGED, SUBMITTED,
DECISION_RECORDED, ACCEPTED, REJECTED, EFFECTS_APPLIED, EFFECTS_FAILED, PROTOCOL_GENERATED, PROTOCOL_FAILED,
SHORTAGE_SUPPLEMENTED (R-13a) –
każde z prefiksem `REALIZATION_`.

## Zasada liczenia plików i podział sesji
Limit 3–4 plików dotyczy plików z logiką i testem. Jednolinijkowe rejestracje (`config/database.ts`, `modules/realization/index.ts`,
`routes/realization.routes.ts`, wpis trasy w `App.tsx`, funkcja dopisana do `realization.service.ts`/`realization.types.ts`) się nie wliczają.
Zadania, które mimo to przekraczają limit, wykonuj w osobnych sesjach (każda kończy się zielonymi komendami z zadania):
- R-15 → **R-15a**: wczytywanie logistyki i braków + test; **R-15b**: akceptacja i potwierdzenie uzupełnienia + test.
- R-27 → **R-27a**: harmonogram + trasy; **R-27b**: widoczność pracownika (D-6); **R-27c**: blokada usuwania brygady (D-4).
- R-48 → **R-48a**: `fieldActions.ts`, `OutboxBar.tsx`, test (kroki 1, 3, 6); **R-48b**: zmiany w `MyFieldTasksPage`, `FieldTaskPage`, `PhotoCapture`, `TimeEntryForm` + test (kroki 2, 4, 5).
- R-49 → **R-49a**: `confirmLogout.ts` + użycie w `Sidebar.tsx` i `Dashboard.tsx` + test (krok 2); **R-49b**: `OfflineFieldGate.tsx` + `App.tsx` + test (kroki 1, 3, 4); **R-49c**: `docs/realizacja/TESTY-TELEFONY.md` (krok 5).
- R-64 → **R-64a**: wydzielenie `pdfKit.ts` bez zmiany protokołu (test R-58 przechodzi); **R-64b**: `ReportPdfService.ts` + trasa + testy.

## Decyzje użytkownika → zadania
| # | Decyzja | Zadania |
|---|---|---|
| 1 | Nowa encja zlecenia grupującego `Task` | R-01, R-05, R-09 |
| 2 | Jeden kontrakt na zlecenie; zadanie w najwyżej jednym aktywnym zleceniu | R-01, R-14 |
| 3 | Planowanie wcześniej, start prac dopiero po gotowości | R-14, R-27, R-34 |
| 4 | Gotowość ze `SubsystemTask` (po `taskNumber`), nie z `Task.status` | R-07, R-15 |
| 5 | Przełącznik „Wymaga prefabrykacji” na typie systemu + zaakceptowane wartości domyślne | R-01, R-20, R-22 |
| 6 | Etap zadania: kompletacja / prefabrykacja / gotowe / w realizacji / zrealizowane | R-07, R-16, R-18 |
| 7 | Gotowość liczy jedna funkcja, test każdego przypadku, ekran pokazuje braki | R-07, R-18 |
| 8 | KOMPLETACJA_WYSYLKI i KOMPLETACJA_SZAF nie trafiają do zlecenia | R-03, R-14 |
| 9 | Niezakończona szafa/wysyłka = ostrzeżenie; status zadań pomocniczych widoczny | R-07, R-18 |
| 10 | Bez `SubsystemTask`: „bez logistyki”, potwierdzenie kierownika, wiele naraz jednym powodem | R-07, R-15, R-19 |
| 11 | Ręczne dopuszczenie niegotowego z powodem w historii | R-15, R-19, R-63 |
| 12 | SERWIS poza tym etapem | R-01, R-14 |
| 13 | % z czynności; zlecenie = średnia; bez dzielenia przez 0; „brak listy czynności”; nie ręcznie | R-08, R-16, R-18 |
| 14 | Uzupełnianie czynności z szablonów bez duplikatów (kreatory kontraktu/podsystemu ich nie kopiują) | R-14 |
| 15 | Szablony czynności edytowalne w UI po polsku; raport typów bez czynności | R-21, R-22 |
| 16 | Technik odhacza na telefonie; czynność ze zdjęciem wymaga zdjęcia | R-35, R-42 |
| 17 | Odbiór = audyt zdjęć, bez formularzy | R-56, R-60 |
| 18 | Zdjęcia przypięte do czynności, na `QualityPhoto` + `PhotoService` | R-36 |
| 19 | Osobno EXIF, pozycja i czas telefonu, czas serwera | R-29, R-36, R-42 |
| 20 | Brak GPS / za daleko → decyzja audytora z uzasadnieniem, bez automatycznego odrzucenia | R-32, R-56, R-60 |
| 21 | Próg 200 m w UI; OTK i LAN bez progu, zapis odległości i decyzji | R-01, R-20, R-32, R-36 |
| 22 | Strony QA, Dział techniczny, Kierownik (funkcja lub kierownik kontraktu); 1 osoba; równolegle | R-01, R-55, R-56 |
| 23 | Odrzucenie z powodem wraca do technika; ponownie akceptują strony, których dotyczy zmiana | R-55, R-56, R-61 |
| 24 | Nikt za dwie strony ani własnych zdjęć/godzin; admin bez wyjątku | R-53, R-55, R-56 |
| 25 | Brak uprawnionej osoby po stronie → widoczne na ekranie | R-55, R-60 |
| 26 | Przypisania w istniejącym ekranie funkcji | R-01, R-02, R-60 |
| 27 | Każda decyzja w historii, także admina | R-56, R-63 |
| 28 | Protokół PDF po komplecie akceptacji, zablokowany | R-53, R-58 |
| 29 | Skan od klienta opcjonalny | R-61 |
| 30 | Workflow sprawdzony i odrzucony (jeden aktywny etap); funkcje użyte | PLAN „Ustalenia”, R-55 |
| 31 | `realizationStartedAt` przy pierwszej pracy, tylko gdy puste i zadanie gotowe | R-34 |
| 32 | DEPLOYED przez `updateStatus`; bez cofania; data tylko gdy pusta; bez logistyki – `Task`; błąd widoczny; test na przypadek; typy kolumn bez zmian | R-57, R-61 |
| 33 | Godziny: początek/koniec, wiele wpisów, bez nakładania | R-33, R-37 |
| 34 | Korekty przez osobne uprawnienie, nie własne, nowy rekord z powodem | R-02, R-38 |
| 35 | Pracownik widzi korekty i komentuje | R-38, R-43 |
| 36 | Rozliczenie: zweryfikowane albo deklarowane z oznaczeniem | R-50, R-51 |
| 37 | Przerwy, dojazd, praca przez północ – tylko deklarowanie | R-29, R-33, R-43 |
| 38 | Porównanie z GPS zdjęć – tylko dane | R-29 |
| 39 | Offline jako bufor ekranu technika | R-45–R-49 |
| 40 | Wpis znika po potwierdzeniu serwera; bez duplikatów | R-36, R-37, R-47 |
| 41 | Licznik i „Wyślij teraz” | R-48 |
| 42 | Wygasła sesja/brak VPN nie kasują bufora | R-47, R-49 |
| 43 | Wylogowanie ostrzega; inny użytkownik nie wyśle | R-46, R-49 |
| 44 | Odrzucone zostają z powodem | R-46, R-47, R-48 |
| 45 | Osobno czas zrobienia i wysłania | R-35, R-36, R-37, R-47 |
| 46 | Brak miejsca → komunikat | R-46, R-48 |
| 47 | Testy Android/iPhone, także po zamknięciu aplikacji | R-49 |
| 48 | serwis.dermag.lan – tylko informacja | R-12 |

## Etapy i zadania
| Etap | Zadania | Działający kawałek |
|---|---|---|
| 0 | R-00 przeniesienie planu | – |
| 1 Lista zleceń | R-01 migracja A · R-02 uprawnienia w kodzie · R-03 contracts + errors · R-04 audit + index · R-05 encje A · R-06 testowa baza · R-07 gotowość · R-08 postęp · R-09 serwis zleceń · R-10 trasy zleceń · R-11 frontend serwis · R-12 lista zleceń · R-13 regresja R24 | lista i tworzenie zleceń z kontraktu |
| 2 Zadania i gotowość | R-13a walidacja, gotowość z brakami, widoczność · R-13b migracja B braków · R-14 dodaj/usuń + czynności · R-15 potwierdzenie gotowości · R-16 szczegóły zlecenia · R-17 trasy · R-18 strona zlecenia · R-19 okna akcji · R-20 ustawienia typów · R-21 szablony czynności · R-22 ekran ustawień · R-23 link z kontraktu · R-24 regresja R25 | zlecenie z zadaniami, etapem, gotowością, % |
| 3 Harmonogram | R-25 migracja C · R-26 encja · R-27 serwis + trasy · R-28 zakładka Harmonogram | plan prac brygad |
| 4 Teren online | R-29 migracja D · R-30 encje zdjęć/godzin · R-31 encje korekt/komentarzy · R-32 geo + kontrola zdjęcia · R-33 logika godzin · R-34 dostęp + start · R-35 czynności · R-36 zdjęcia · R-37 godziny · R-38 korekty/komentarze · R-39 trasy terenowe · R-40 serwis frontend · R-41 Moje zadania · R-42 ekran zadania · R-43 godziny UI · R-44 regresja R26 | technik pracuje online |
| 5 Offline | R-45 PWA · R-46 bufor IndexedDB · R-47 wysyłka bufora · R-48 bufor w ekranie technika · R-49 sesja i wylogowanie + testy na telefonach | technik pracuje bez sieci |
| 6 Rozliczenie | R-50 serwis rozliczenia + materiały · R-51 zakładka Rozliczenie · R-52 regresja R27 | materiały i robocizna |
| 7 Odbiór | R-53 migracja G · R-54 encje · R-55 logika odbioru · R-56 zgłoszenie i decyzje · R-57 skutki odbioru · R-58 protokół PDF · R-59 trasy odbioru · R-60 ekran Do odbioru · R-61 zakładka Odbiór · R-62 regresja R28 | odbiór i protokół |
| 8 Historia i raport | R-63 historia · R-64 raport PDF · R-65 zakładki Historia i Raport · R-66 regresja R29 | raport końcowy i logi |

Zadania wykonuj w kolejności numerów (R-13a i R-13b po R-13, przed R-14). Każdy plik zadania podaje swoje zależności.

## Ryzyka i ograniczenia
- `vite-plugin-pwa` i `fake-indexeddb` wymagają `npm install` (sieć) w czasie implementacji, testy nie. Jeśli
  `npm audit --audit-level=high` (R9) zgłosi błąd – zatrzymaj zadanie i zgłoś, nie obniżaj progów.
- iPhone nie ma Background Sync: wysyłka przy otwarciu aplikacji, po powrocie sieci i przyciskiem. Testy na urządzeniach ręczne (R-49).
- Offline po ponownym otwarciu bez sieci: profil ostatnio zalogowanej osoby (usuwany przy wylogowaniu). Wysyła tylko ta osoba.
- iPhone wysyła z aparatu JPEG; HEIC z galerii zostanie odrzucony przez istniejący filtr (komunikat PL).
- `usedQuantity` zmieniają też formularze z Tabelą BOM (R5); każda zmiana w module trafia do audytu.
- Brak szablonów czynności w bazie – do czasu uzupełnienia w ustawieniach zadania pokazują „brak listy czynności”.

## Walidacja końcowa
backend: `npm run typecheck`, `npm test`, testy integracyjne realizacji, `npm run test:regression` (R1–R17, R24–R29);
frontend: `npm run build`, `npm test`, `npm run lint`; ręcznie lista z R-49 na Androidzie i iPhonie.
