# Glass Launcher

Launcher gier na Windows w stylu menu PlayStation 5 z interfejsem liquid glass.

## Jak zbudować .exe (GitHub Actions)
1. Wrzuć zawartość tego folderu do repozytorium na GitHubie (razem z folderem `.github`).
2. Wejdź w **Actions → Build Windows EXE → Run workflow** (lub po prostu zrób push).
3. Po kilku minutach pobierz artefakt **GlassLauncher-Windows**:
   - `GlassLauncher-Setup-1.0.0.exe` – instalator (dodaje skrót do menu Start i wyszukiwarki Windows)
   - `GlassLauncher-Portable-1.0.0.exe` – wersja bez instalacji

## Obsługa
- **+** na początku paska – wybierz plik .exe (można też przeciągnąć plik/skrót .lnk do okna albo skopiować plik w Eksploratorze i nacisnąć **Ctrl+V**).
- **← → / A D / kółko myszy / D-pad** – wybór gry, **Enter / klik / przycisk A** – uruchom.
- **M / prawy przycisk** – menu gry (zmień nazwę, pokaż w folderze, usuń), **S** – ustawienia.
- Gra startuje we własnym folderze (obok jej plików dll i danych).
- Ustawienia: motyw tła, przezroczystość szkła (domyślnie 100%), autostart, skróty w menu Start/wyszukiwarce, pełny ekran.

## Uruchomienie lokalne
```
npm install
npm start
```
