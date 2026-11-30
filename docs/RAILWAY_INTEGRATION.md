# Integracja danych kolejowych PKP PLK

## Źródła danych

Linie i korytarze są importowane z pliku `backend/src/seeds/grover_railway_seed_2026-11-30.json`, opracowanego na podstawie **Regulaminu sieci PKP PLK 2026/2027**: załącznik 1 (wersja 22), punkty 2.14 i 2.6. Stan danych: 30.11.2026.

`otherManager` opisuje linie zarządzane poza PLK: `KRAJ` oznacza linię poza zarządem PLK, a `KRAJ/PLK` — linię innego zarządcy przekazaną PLK do eksploatacji. `manager` zachowuje zgodność starego API: dla pustego `otherManager` przyjmuje `PKP PLK S.A.`, a w pozostałych przypadkach jego wartość.

Przypisania i przebieg korytarzy AGC/AGTC są **wyliczone** na podstawie danych wejściowych i oznaczone `derived`; nie są bezpośrednio danymi PLK.

Platforma korzysta także z otwartych/public domain danych kolejowych:

| Źródło | Dane | Licencja |
|--------|------|----------|
| **PKP PLK S.A.** | Regulamin sieci 2026/2027 (załącznik 1, punkty 2.14 i 2.6) | Dane publiczne |
| **OpenStreetMap / Overpass API** | Stacje, posterunki, przystanki (`railway=station`, `railway=halt`) | ODbL |
| **OpenRailwayMap** | Wizualna warstwa tiles linii kolejowych | CC-BY-SA 2.0 |

---

## Baza danych

### Tabele

#### `railway_lines`

| Kolumna | Typ | Opis |
|---------|-----|------|
| `id` | SERIAL PK | Identyfikator |
| `code` | VARCHAR(20) UNIQUE | Kanoniczny numer linii, np. `1`, `91` |
| `name` | VARCHAR(200) | Nazwa np. `Tłuszcz – Ostrów Mazowiecka` |
| `km_from` | DECIMAL(8,3) | Km początkowy |
| `km_to` | DECIMAL(8,3) | Km końcowy |
| `km_from_plk`, `km_to_plk` | DECIMAL(8,3) | Zakres kilometrażu PLK; wartości ujemne są dozwolone |
| `length_km` | DECIMAL(8,3) | Długość linii (kmTo - kmFrom) |
| `other_manager` | VARCHAR(100) | Kod innego zarządcy według Regulaminu sieci |
| `manager` | VARCHAR(100) | Pole zgodności API: PLK albo wartość `other_manager` |
| `gauge` | INTEGER | Rozstaw szyn w mm |
| `source`, `verified_at` | VARCHAR(255), DATE | Źródło i data weryfikacji |
| `in_annex1` | BOOLEAN | Czy linia figuruje w załączniku 1 |
| `active` | BOOLEAN | Czy linia aktywna |

#### `railway_corridors` i `railway_corridor_segments`

`railway_corridors` przechowuje kod, typ (`AGC`/`AGTC`), nazwę i flagę `derived`. Segmenty wskazują korytarz i linię kolejową, kolejność przebiegu, punkty końcowe, kilometraż i kierunek. Kilometraże są `DECIMAL(8,3)` i mogą być ujemne.

#### `railway_stations`

| Kolumna | Typ | Opis |
|---------|-----|------|
| `id` | SERIAL PK | Identyfikator |
| `name` | VARCHAR(200) | Nazwa stacji/posterunku |
| `code` | VARCHAR(20) | Kod posterunku (np. `WAWA`) |
| `line_code` | VARCHAR(20) | Kod linii (FK logiczne do `railway_lines.code`) |
| `line_id` | INTEGER FK | FK do `railway_lines.id` (z kaskadowym DELETE) |
| `type` | VARCHAR(30) | Typ: `stacja`, `posterunek`, `LCS`, `nastawnia`, `przystanek`, `inne` |
| `km_position` | DECIMAL(8,3) | Pozycja kilometryczna na linii |
| `latitude` | DECIMAL(10,7) | Szerokość geograficzna |
| `longitude` | DECIMAL(10,7) | Długość geograficzna |
| `municipality` | VARCHAR(100) | Miejscowość |
| `active` | BOOLEAN | Czy stacja aktywna |

### Migracja

Migracja rozszerzająca tabele jest zarejestrowana w `AppDataSource` jako `AddRailwayReferenceData1796040000000` (plik z datą `20261130`). Migracja dodaje kolumny i tabele idempotentnie; istniejące `LK-N` zmienia na kanoniczne `N` (również usuwa zera wiodące), zachowując identyfikatory linii oraz aktualizując `railway_stations.line_code`. Pomocnicza tabela migracyjna zapisuje mapowanie potrzebne do bezpiecznego `down`.

```bash
# Uruchomienie migracji (przez TypeORM)
npm run migration:run
```

### Seed

`RailwayReferenceDataSeed` wczytuje oficjalny plik JSON przez ścieżkę zbudowaną z `path.join(__dirname, ...)`. Seed upsertuje linie i korytarze po kodzie, a segmenty każdego uruchomienia odtwarza w transakcji. Linie spoza pliku pozostają w bazie i są oznaczane `active=false`; ich kody są logowane.

Na bazie, która zawierała wszystkie wpisy starego seedera, 9 nieobecnych w źródle rekordów (`65`, `222`, `E-20`, `E-30`, `E-59`, `E-65`, `CE-20`, `CE-30`, `CE-65`) zostaje zachowanych jako nieaktywne. W takim przypadku 730 rekordów źródłowych współistnieje z tymi 9 rekordami; nie są one usuwane, aby nie ryzykować utraty danych powiązanych.

Seed uruchamiany jest przez istniejący `DatabaseSeeder.seed()` (także w ścieżce migracji i seedowania opisanej w PR #711/#713). `backend/tsconfig.json` ma `resolveJsonModule: true` i obejmuje `src/**/*`; build kopiuje JSON do `dist/seeds/` i sprawdza jego obecność w produkcyjnym artefakcie.

### Aktualizacja danych linii

Przy publikacji nowej wersji Regulaminu sieci:

1. Zaktualizuj wersjonowany plik JSON na podstawie właściwego załącznika i sprawdź liczbę oraz spójność linii, korytarzy i segmentów.
2. Nie edytuj ręcznie wyliczonych przypisań bez weryfikacji ich źródła; zachowaj `derived=true` dla korytarzy.
3. Zmień stałą nazwy pliku seedera i krok kopiowania zasobu w `backend/package.json` oraz test artefaktu w `backend/scripts/check-build-assets.js`.
4. Zaktualizuj źródło, datę `meta.asOf`, oczekiwane liczby rekordów w seederze i ten dokument; uruchom migracje oraz seed, a następnie testy backendu i build.

### Importowanie stacji z OpenStreetMap

Stacje można pobrać z Overpass API i zaimportować do bazy:

```bash
# Przykładowe zapytanie Overpass dla stacji w Polsce
curl "https://overpass-api.de/api/interpreter" \
  -d '[out:json];(node["railway"="station"](49,14,54.9,24.2);node["railway"="halt"](49,14,54.9,24.2););out body;' \
  > /tmp/stations.json
```

---

## API Endpointy

Wszystkie endpointy wymagają uwierzytelnienia JWT (Bearer token lub cookie).

Base path: `/api/railway`

### GET `/api/railway/lines`

Lista linii kolejowych z opcjonalnym filtrowaniem.

**Parametry zapytania:**
- `q` (opcjonalne) — fragment numeru lub nazwy linii; stary zapis `LK-N` jest akceptowany jako alias
- `active` (opcjonalne) — `true` (domyślnie), `false` albo `all`
- `corridor` (opcjonalne) — kod korytarza, np. `E 20`

**Przykład:**
```bash
GET /api/railway/lines?q=1&active=all
```

**Odpowiedź:**
```json
{
  "success": true,
  "data": [
    { "id": 1, "code": "1", "name": "WARSZAWA ZACHODNIA - KATOWICE", "kmFrom": 2.405, "kmTo": 318.686, "manager": "PKP PLK S.A." }
  ]
}
```

---

### GET `/api/railway/lines/:code`

Szczegóły linii po kodzie.

Odpowiedź zawiera również `corridorSegments` wraz z korytarzami. Stare kody `LK-N` są akceptowane jako alias kanonicznego numeru `N`.

### GET `/api/railway/corridors`, `/api/railway/corridors/:code`

Lista lub szczegóły korytarza AGC/AGTC wraz z uporządkowanymi segmentami i powiązanymi liniami.

### GET `/api/railway/corridors/:code/lines`

Lista linii przypisanych do wskazanego korytarza.

**Przykład:**
```bash
GET /api/railway/lines/LK-221
```

---

### GET `/api/railway/stations`

Autocomplete stacji kolejowych.

**Parametry zapytania:**
- `q` (wymagane) — fragment nazwy stacji
- `line` (opcjonalne) — kod linii (filtrowanie)
- `limit` (opcjonalne) — max wyników, domyślnie 10

**Przykład:**
```bash
GET /api/railway/stations?q=Wars&line=LK-1&limit=5
```

---

### GET `/api/railway/stations/line/:lineCode`

Wszystkie stacje na danej linii, posortowane po kilometrażu.

**Przykład:**
```bash
GET /api/railway/stations/line/LK-1
```

---

### POST `/api/railway/validate-km`

Walidacja czy podany kilometraż mieści się w zakresie linii.

**Body:**
```json
{ "km": 350, "lineCode": "LK-1" }
```

**Odpowiedź:**
```json
{
  "success": true,
  "data": { "valid": false, "min": 2.405, "max": 318.686, "message": "..." }
}
```

`usePlkRange: true` w body przełącza walidację na `kmFromPlk`/`kmToPlk`. Nieznany kod zwraca `valid=false` i komunikat, a nie umowny zakres.

---

## Komponenty Frontend

### `<RailwayLineSelect>`

Zastępuje zwykły `<input type="text">` dla pola `liniaKolejowa`.

```tsx
import { RailwayLineSelect } from '../components/common/RailwayLineSelect';

<RailwayLineSelect
  value={detail.liniaKolejowa || ''}
  onChange={(code) => updateTask({ liniaKolejowa: code })}
  placeholder="np. LK-221, E-20"
/>
```

- Wyświetla dropdown z dopasowaniami (debounce 300ms, cache)
- Po wyborze przekazuje **tylko kanoniczny numer** (np. `"1"`); wpisy `LK-N` są nadal akceptowane jako starszy format
- Fallback: przy wpisaniu nierozpoznanego kodu stosuje `formatLiniaKolejowa()`
- Pokazuje korytarze oraz oznacza linie nieaktywne; użytkownik może filtrować po korytarzu
- Błędy pobierania danych są widoczne i można ponowić próbę

---

### `<StationAutocomplete>`

Autocomplete dla stacji/posterunków.

```tsx
import { StationAutocomplete } from '../components/common/StationAutocomplete';

<StationAutocomplete
  value={detail.nazwaLCS || ''}
  onChange={(v) => updateTask({ nazwaLCS: v })}
  onSelect={(station) => {
    updateTask({
      nazwaLCS: station.name,
      miejscowosc: station.municipality ?? undefined,
      kilometraz: station.kmPosition?.toString() ?? undefined,
    });
  }}
  lineCode={detail.liniaKolejowa}
  filterType={['LCS', 'nastawnia']}
/>
```

---

### `<KilometrazInput>`

Wrapper dla pola kilometraż z opcjonalną walidacją zakresu linii.

```tsx
import { KilometrazInput } from '../components/common/KilometrazInput';

<KilometrazInput
  value={detail.kilometraz || ''}
  onChange={(v) => updateTask({ kilometraz: v })}
  onBlur={(v) => handleKilometrazBlur(subsystemIdx, taskIdx, v)}
  lineCode={detail.liniaKolejowa || detectedRailwayLine}
  required
/>
```

Obsługuje ujemne kilometraże i trzy miejsca dziesiętne. Pokazuje zakres wybranej linii; wartość poza zakresem wyświetla czytelny błąd, a błąd sieciowy ma komunikat i przycisk ponowienia.

---

### Warstwa OpenRailwayMap na mapie (`TasksMapPage`)

Na stronie mapy zadań dostępna jest przełączalna nakładka z liniami kolejowymi (OpenRailwayMap) widoczna w kontrolce warstw (prawy górny róg mapy).

Tiles URL: `https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png`

Ta opcjonalna nakładka pozostaje bezpośrednia: ma osobnego dostawcę, politykę
użycia i atrybucję; nie jest częścią cache OSM. Przeglądarka pobiera **mapę
bazową** wyłącznie z `/api/tiles/{z}/{x}/{y}.png`. Backend pobiera ją z
`https://tile.openstreetmap.org` tylko na żądanie, bez prefetchu, i pokazuje
atrybucję OpenStreetMap. Należy ustawić `TILE_USER_AGENT` na nazwę aplikacji i
rzeczywisty adres kontaktowy oraz przestrzegać
[polityki kafelków OSM](https://operations.osmfoundation.org/policies/tiles/).

Katalog `TILE_CACHE_DIR` zawiera `z/x/y.png` i `z/x/y.png.json` z czasem
wygaśnięcia oraz walidatorami. Zapisy są atomowe; równoległe żądania tego
samego kafelka współdzielą pobranie. `Cache-Control` lub `Expires` określa TTL
ograniczony przez `TILE_CACHE_MIN_TTL` i `TILE_CACHE_MAX_TTL` (sekundy, oba
domyślnie 604800); `no-cache` wymusza rewalidację, `no-store` i `private`
uniemożliwiają współdzielone buforowanie. Po wygaśnięciu backend wysyła
`If-None-Match`/`If-Modified-Since`; 304 odświeża cache. `X-Cache` przyjmuje
`MISS`, `HIT`, `REVALIDATED` lub `STALE`. Przy 429, 5xx lub błędzie sieci
serwowany jest przeterminowany kafelek; bez niego zwracany jest błąd 503.
Błędy są zapamiętywane na 60 sekund. Wiele instancji backendu ma niezależne
limity i deduplikację w pamięci: należy ograniczyć je również na poziomie
wdrożenia.

`TILE_UPSTREAM_CONCURRENCY` ogranicza pobrania (domyślnie 4), a
`TILE_CACHE_MAX_MB` włącza godzinne usuwanie najstarszych obrazów (0 wyłącza).
W Compose `tile_cache` jest trwałym wolumenem montowanym pod stałą ścieżką
`/app/backend/tile-cache`; poza Compose należy wskazać zapisywalny trwały
katalog przez `TILE_CACHE_DIR`. Statystyki i czyszczenie są dostępne wyłącznie
dla administratorów przez `/api/tiles/cache/stats` i `DELETE /api/tiles/cache`.
Publiczny endpoint kafelków ma limit na adres IP.

Motyw husky pokazuje oryginalne kolory, grover stosuje filtr CSS tylko do
warstwy bazowej. Filtr i kolor tła można zmienić przez zmienne
`--map-tiles-filter-dark` i `--map-tiles-bg-dark` w `mapTheme.css`; markery,
kontrolki i nakładka kolejowa nie są filtrowane.

---

## Hooks

### `useLineSearch(query)`

```ts
import { useLineSearch } from '../hooks/useRailwayAutocomplete';

const { lines, loading } = useLineSearch('LK-2');
```

### `useStationSearch(query, lineCode?)`

```ts
import { useStationSearch } from '../hooks/useRailwayAutocomplete';

const { stations, loading } = useStationSearch('Wars', 'LK-1');
```

Oba hooki mają debounce 300ms i cache w pamięci (resetowany przy odmontowaniu komponentu).
