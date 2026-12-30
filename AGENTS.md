\# Zasady dla agentów



\- Interfejs i dokumentacja po polsku, nazwy w kodzie po angielsku.

\- Nie zmieniaj niczego poza zakresem zadania.

\- Nie rób push. Nie uruchamiaj npm audit fix.



\## Środowisko

\- System Windows, terminal PowerShell. Nie używaj poleceń linuksowych

&#x20; (ls -la, cat, grep, rm, touch, export) ani operatora \&\&.

\- Do czytania i szukania używaj narzędzi read, glob i grep zamiast terminala.

\- Zamiast \&\& podawaj polecenia osobno.

\- Ścieżki ze spacjami bierz w cudzysłów.


- Zamiast czytac cale pliki, uzywaj: graphify def NAZWA, graphify callers NAZWA, graphify outline PLIK. Po zmianach: graphify update . (katalogu graphify-out nie commituj).
