# Poprawka zadań: `realization.verifyTime` dla funkcji QA, działu technicznego i kierowników robót

Zakres: TYLKO pliki zadań w `.kilo/plans/1798633294458-realizacja-*.md`. Bez zmian w kodzie.

## Ustalenia z kodu
- `checkPermission` (`backend/src/middleware/permissions.ts:16`) bierze `EffectivePermissionsService.forRequest(req).permissions`.
- `EffectivePermissionsService.merge` (`backend/src/modules/function-groups/services/EffectivePermissionsService.ts:44`)
  dodaje do uprawnień roli każdą akcję `=== true` z aktywnych funkcji (aktywna grupa + członkostwo w okresie `validFrom/validTo`).
  Klucz `all` pochodzi tylko z roli. Wniosek: uprawnienia funkcji DZIAŁAJĄ w `checkPermission`; wystarczy nadać je w danych.
- Frontend też dostaje uprawnienia efektywne (`AuthController.ts:658-671`, `auth.ts:88`), więc `hasPermission('realization','verifyTime')` z R-51 zadziała bez zmian.
- Problem 1: R-01 nadaje `REALIZATION_QA`/`SITE_MANAGERS` tylko `{"realization":{"read":true}}`, a `TECHNICAL_REVIEW` – `{}`.
- Problem 2: `TECHNICAL_REVIEW` już istnieje w bazach (seeder `DatabaseSeeder.ts:237`, permissions `{}`), więc `INSERT ... ON CONFLICT DO NOTHING` nigdy nie nada mu uprawnień – potrzebny osobny `UPDATE` z łączeniem JSONB.
- Problem 3: seeder zapisuje wszystkim funkcjom `permissions: {}` (`DatabaseSeeder.ts:243`), więc warunkowy krok 4 w R-02 da na świeżej instalacji brak uprawnień.

## Decyzja
`verifyTime` + `read` dostają funkcje: `REALIZATION_QA`, `TECHNICAL_REVIEW`, `SITE_MANAGERS` (kierownicy robót = „kierownicy” z założenia; rola `manager` zostaje z `verifyTime`).
Wartość: `{"realization":{"read":true,"verifyTime":true}}`.

## Zadania
1. `1798633294458-realizacja-R-01.md`, krok 4:
   - w `INSERT` dla `REALIZATION_QA` i `SITE_MANAGERS` ustaw `'{"realization":{"read":true,"verifyTime":true}}'`;
   - wiersz `TECHNICAL_REVIEW` zostaje (dla baz bez niego), ale z tą samą wartością;
   - dodaj po `INSERT`:
     `UPDATE function_groups SET permissions = jsonb_set(COALESCE(permissions,'{}'::jsonb), '{realization}', COALESCE(permissions->'realization','{}'::jsonb) || '{"read":true,"verifyTime":true}'::jsonb, true) WHERE key IN ('REALIZATION_QA','SITE_MANAGERS','TECHNICAL_REVIEW');`
     (idempotentne, nie kasuje innych modułów np. `workflow`).
   - krok 5 `down`: dopisz `UPDATE function_groups SET permissions = permissions - 'realization' WHERE key = 'TECHNICAL_REVIEW';`.
   - Testy: zamień „istniejąca wcześniej `TECHNICAL_REVIEW` nie jest zmieniona” na: „`TECHNICAL_REVIEW` wstawiona przed migracją z `{"workflow":{"x":true}}` ma po migracji `workflow.x=true` oraz `realization.read/verifyTime=true`; `REALIZATION_QA` i `SITE_MANAGERS` mają `realization.verifyTime=true`; po drugim `up` wartości bez zmian”.
2. `1798633294458-realizacja-R-02.md`:
   - Cel i krok 4: seeder dopisuje `REALIZATION_QA`, `SITE_MANAGERS` i ustawia permissions per grupa: te dwie i `TECHNICAL_REVIEW` → `{ realization: { read: true, verifyTime: true } }`, `PROCESS_*` → `{}` (zamiast warunkowego „jeśli lista ustawia…”). Istniejących grup seeder nie aktualizuje (robi to migracja).
   - Testy: w `backend/tests/unit/services/DatabaseSeeder.test.ts` asercja, że nowo tworzone `REALIZATION_QA`/`TECHNICAL_REVIEW` mają `realization.verifyTime=true` (linia 192 tego testu ma `TECHNICAL_REVIEW` z `{}` jako istniejący – ma pozostać bez zapisu).
   - „Czego NIE ruszać” bez zmian (`permissions.ts`, `EffectivePermissionsService`).
3. `1798633294458-realizacja-R-39.md`, testy: dodaj „korekta przez użytkownika z rolą bez `verifyTime`, ale z aktywną funkcją `REALIZATION_QA` (atrapa `forRequest` zwraca scalone uprawnienia) → przechodzi dalej (nie 403)”.
4. `1798633294458-realizacja-plan.md`, linia 115: zamień opis uprawnień funkcji na `{"realization":{"read":true,"verifyTime":true}}` dla `REALIZATION_QA`, `SITE_MANAGERS`, `TECHNICAL_REVIEW` (dla tej ostatniej scalane z istniejącymi).
5. Sprawdź grepem `verifyTime` w pozostałych zadaniach (R-38, R-51, WSPOLNE) – opisy „osoba z `verifyTime`” są poprawne, nie zmieniaj.

## Ryzyka
- R-55: osoba z `TECHNICAL_REVIEW`/`REALIZATION_QA` może teraz korygować godziny i akceptować odbiór – reguła „nie akceptuje własnych godzin” dotyczy autora wpisu; korekta nie czyni autorem. Bez zmian, tylko odnotować przy przeglądzie.
- Nadanie `TECHNICAL_REVIEW` modułu `realization` daje jej też `read` w realizacji – zamierzone (dział techniczny akceptuje odbiór).

## Weryfikacja
- Grep `verifyTime` w `.kilo/plans` pokazuje spójne wartości w R-01, R-02, planie głównym.
- `git diff --stat` – zmienione wyłącznie pliki `.md` zadań.
