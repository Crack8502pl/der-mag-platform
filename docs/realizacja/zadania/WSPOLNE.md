# Wspólne zasady dla zadań R-XX (czytaj przy każdym zadaniu)

Docelowa ścieżka tego pliku: `docs/realizacja/zadania/WSPOLNE.md`.

## Zasady projektu (obowiązkowe)
- Tylko TypeScript. Teksty w interfejsie, komunikaty błędów i dokumentacja PO POLSKU. Nazwy w kodzie po angielsku.
- Moduł backendu: `backend/src/modules/realization/` (układ jak `modules/variable-engine` i `modules/workflow`:
  `contracts.ts`, `errors.ts`, `audit.ts`, `logic/`, `entities/`, `services/`, `controllers/`, `routes/`, `index.ts`).
- Schemat bazy WYŁĄCZNIE przez nową migrację w `backend/src/migrations`, dopisaną do listy `migrations: [...]`
  w `backend/src/config/database.ts`. Nigdy `synchronize`. Encja ma dokładnie te kolumny, które tworzy migracja.
- Nowe kolumny dat: `TIMESTAMPTZ` w SQL i `type: 'timestamptz'` w encji.
- Każdy `@Column` dla string/boolean ma jawny `type` (`'varchar'`, `'text'`, `'boolean'`). tsx nie emituje metadanych.
- Uprawnienia: tylko `checkPermission(module, action)` z `backend/src/middleware/permissions.ts`
  (używa `EffectivePermissionsService`) albo `EffectivePermissionsService.forRequest(req)`.
- Zdarzenia: tylko `DomainEventBus` (`backend/src/modules/events/DomainEventBus.ts`), publikacja po commit (`afterCommit`).
- Dziennik audytowy: każda zmiana stanu = `recordRealizationAudit(...)` W TEJ SAMEJ transakcji, także dla admina.
  Do `audit_logs` tylko INSERT (nigdy UPDATE/DELETE).
- Uprawnienie admina `all` NIE omija reguł odbioru (akceptacji).
- Interfejs: bez JSON, bez nazw tabel, bez kluczy technicznych, bez wyrażeń.
- Ekrany działają na telefonie (360 px): jedna kolumna, przyciski min. 44 px wysokości.
- Każda zmiana zachowania ma test. Testy bez internetu.
- Nic poza zakresem zadania. Bez refaktoryzacji „przy okazji”. Nie zmieniaj plików spoza listy zadania.

## Wzorce backendu

### Aktor
```ts
import type { RolePermissions } from '../../entities/Role';
export interface RealizationActor { id: number; permissions: RolePermissions; }
```
(zdefiniowany w `backend/src/modules/realization/contracts.ts`).

### Kontroler
Wszystkie kontrolery używają `handle` z `backend/src/modules/realization/controllers/handle.ts` (powstaje w R-10):
```ts
export function handle(operation: (req: Request, actor: RealizationActor) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const effective = await EffectivePermissionsService.forRequest(req);
      if (!req.userId || !effective) throw new RealizationError('FORBIDDEN', 'Brak przypisanej roli.');
      const data = await operation(req, { id: req.userId, permissions: effective.permissions });
      res.status(status).json({ success: true, data });
    } catch (error) {
      if (error instanceof RealizationError) {
        res.status(error.status).json({ success: false, code: error.code, message: error.message, details: error.details });
      } else {
        serverLogger.error('[Realizacja] Błąd:', error);
        res.status(500).json({ success: false, message: 'Nie udało się wykonać operacji realizacji.' });
      }
    }
  };
}
```

### Serwis z transakcją, audytem i zdarzeniem
```ts
export class XService {
  constructor(
    private readonly dataSource: DataSource = AppDataSource,
    private readonly bus: DomainEventBus = domainEventBus,
  ) {}

  async doSomething(input: unknown, actor: RealizationActor) {
    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      // walidacja i zapis przez manager.getRepository(...) albo manager.query(...)
      await recordRealizationAudit(manager, 'REALIZATION_ORDER_CREATED', actor.id, 'realization_order', { orderId: 1 });
      emit({ type: 'REALIZATION_ORDER_CREATED', actorId: actor.id, subject: { type: 'REALIZATION_ORDER', id: 1 }, payload: { orderId: 1 } });
      return result;
    });
  }
}
export const xService = new XService();
```
Każdy wpis audytu dotyczący zlecenia MA w `details` pole `orderId` (liczba). Historia zlecenia (R-63) szuka po nim.
Odczyt bez zmian stanu nie potrzebuje transakcji ani audytu.

### Trasy
Jeden router: `backend/src/modules/realization/routes/realization.routes.ts`, podpięty w
`backend/src/routes/index.ts` jako `router.use('/realization', realizationRoutes);` (pełna ścieżka `/api/realization/...`).
```ts
const router = Router();
router.use(authenticate);
router.get('/orders', checkPermission('realization', 'read'), OrdersController.list);
export default router;
```

### Odpowiedź API
`{ success: true, data }` albo `{ success: false, code, message, details? }`.
Kody `RealizationError`: `VALIDATION_FAILED` 400, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `NOT_READY` 409.

### Uprawnienia modułu (klucz `realization`)
`read` (podgląd), `plan` (zlecenia, zadania w zleceniu, harmonogram, potwierdzanie gotowości),
`execute` (praca w terenie: czynności, zdjęcia, godziny, materiały, zgłoszenie do odbioru),
`verifyTime` (korekty godzin), `settings` (ustawienia typów i szablony czynności), `report` (raport końcowy).
Akceptacja odbioru NIE jest uprawnieniem roli – decyduje członkostwo w funkcji (patrz PLAN.md).

## Testy backendu
- Jednostkowe: `backend/tests/unit/modules/realization/**/*.test.ts`.
- Integracyjne (PostgreSQL, własny schemat): `backend/tests/integration/realization/*.test.ts`, pomocnik
  `backend/tests/integration/realization/realizationTestDb.ts` (R-06). Bez `FORM_ENGINE_TEST_DATABASE_URL` pomijane.
- Regresja (działający serwer): `backend/tests/regression/rNN-*.test.ts`, pomocnik `backend/tests/regression/helpers.ts`.
  R18–R23 zarezerwowane przez Etap 2. Realizacja: R24–R29.

### Test trasy (supertest) – wzorzec
```ts
import express from 'express';
import request from 'supertest';
jest.mock('../../../../src/middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.userId = 1; next(); },
}));
jest.mock('../../../../src/modules/function-groups/services/EffectivePermissionsService', () => ({
  EffectivePermissionsService: { forRequest: jest.fn() },
}));
import { EffectivePermissionsService } from '../../../../src/modules/function-groups/services/EffectivePermissionsService';
const allow = (permissions: object) => (EffectivePermissionsService.forRequest as jest.Mock)
  .mockResolvedValue({ userId: 1, roleName: 'x', rolePermissions: permissions, permissions, functionGroups: [] });
```
(liczba `../` zależy od głębokości pliku testu; plik w `backend/tests/unit/modules/realization/` ma 4 poziomy).

## Komendy (PowerShell; katalog `backend/` albo `frontend/`)
- backend: `npm run typecheck`; `npx jest tests/unit/modules/realization`; całość: `npm test`.
- integracja: `$env:FORM_ENGINE_TEST_DATABASE_URL="postgres://user:haslo@localhost:5432/baza_testowa"; npx jest tests/integration/realization --runInBand`
- regresja (serwer działa): `npm run test:regression -- --runTestsByPath tests/regression/<plik>`
- frontend: `npm run build`; `npm test`; `npm run lint`.

## Wzorce frontendu
- Klient HTTP: `import api from './api';` (`frontend/src/services/api.ts`); dane w `response.data.data`.
- Serwis: `frontend/src/services/realization.service.ts`; typy: `frontend/src/types/realization.types.ts`.
- Komponenty: `frontend/src/components/realization/`; style: `frontend/src/components/realization/Realization.css`.
- Uprawnienia: `const { hasPermission } = usePermissions(); hasPermission('realization', 'plan')`.
- Testy: vitest + @testing-library/react w `frontend/src/components/realization/__tests__/`, serwis mockowany `vi.mock`.
- Daty pokazuj jako `toLocaleString('pl-PL')`. Etykiety statusów z mapy w `realization.types.ts`, nigdy surowy kod.
## Środowisko
- System Windows, terminal PowerShell. Nie używaj poleceń linuksowych
  (ls -la, cat, grep, rm, touch, export) ani operatora &&.
- Do czytania i szukania używaj narzędzi read, glob i grep zamiast terminala.
- Zamiast && podawaj polecenia osobno.
- Ścieżki ze spacjami bierz w cudzysłów.
## Komendy z zadań uruchamiaj z głównego folderu:
Komendy z zadań uruchamiaj z głównego folderu:
"npm run typecheck" to "npm --prefix backend run typecheck",
"npx jest <ścieżka>" to "npm --prefix backend test -- <ścieżka> --runInBand".
- Nie uruchamiaj testow z tests/regression (wymagaja serwera).
- Blad w fileUpload.test.ts na Windows jest znany, nie poprawiaj.
- Wszystkie testy: npm --prefix backend test -- --testPathIgnorePatterns node_modules regression
- W testach mocki rzutuj jako jest.Mock.

- Testowa baza: postgresql://postgres:test@localhost:55432/grover_test (kontener grover-test-db).
- Nie zgaduj hasel i nie probuj innych baz. Jesli polaczenie nie dziala, zatrzymaj sie i zapytaj.
