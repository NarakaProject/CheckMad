# Game Design & Rules Specification: **CheckMad**

Dokumen ini adalah spesifikasi baku (*Single Source of Truth*) untuk pengembangan prototipe **CheckMad** berbasis Web (TypeScript/JavaScript), mencakup struktur papan, susunan unit, ekonomi, aturan gerak dan serang tiap bidak, sistem ranjau, penilaian analisis langkah (*Move Analyzer*), dan spesifikasi *Admin/Debug Panel*.

---

## 1. Identitas & Fondasi Sistem

* **Nama Game:** CheckMad
* **Genre:** Asymmetric High-Stakes Tactical Board Game
* **Dimensi Papan:** **24 × 24 petak** (`576` petak total)
* **Sumbu Horizontal (Kolom):** `A` sampai `X` (`index 0–23`)
* **Sumbu Vertikal (Baris):** `1` sampai `24` (`index 0–23`)


* **Jumlah Pemain:** 2 Pemain (`Player 1` / Sisi Bawah, `Player 2` / Sisi Atas)
* **Alur Giliran (*Turn Economy*) & Kondisi Akhir Pertandingan:**
* Sistem berbasis giliran bergantian (*turn-based*).
* Setiap pemain memiliki **1 Aksi Utama per *turn*** (memindahkan bidak, melakukan serangan jarak jauh, atau mengaktifkan *skill/power* aktif), kecuali dinyatakan lain pada aturan bidak tertentu.
* Pergerakan dan eksekusi serangan jarak jauh terpisah dalam *turn* yang berbeda untuk unit *ranged* (mencegah *hit-and-run* instan tanpa risiko).
* **Raja Tidak Dapat Dieliminasi:** **Raja** tidak pernah dapat dibunuh atau dihapus dari papan (termasuk oleh *Sniper LoS*, *Nuclear Bomb 5×5*, *Godzilla Sweep*, maupun ranjau *Saboteur*). Setiap ancaman ke petak Raja memicu status **Check** (`inCheck`). Saat berada dalam `inCheck`, pemain **wajib** memilih aksi legal yang menghilangkan ancaman terhadap Raja (gerak Raja ke petak aman, *Teleporter Extraction* ke petak aman, memakan pengancam, atau memblokir jalur).
* **Checkmate, Stalemate & Resign:** Jika pemain dalam kondisi `inCheck` dan tidak memiliki satu pun aksi legal untuk keluar dari ancaman, pertandingan berakhir dengan **Checkmate** (`gameOver = true`, `winReason = 'CHECKMATE'`). Jika tidak dalam `inCheck` namun tanpa aksi legal, berakhir **Stalemate** (`DRAW`). Pemain aktif juga dapat memilih **Resign** kapan saja (`winReason = 'RESIGN'`, lawan menang).



---

## 2. Tata Letak Papan & Komposisi Roster (48 Bidak per Pemain / 96 Total)

Setiap pemain mengendalikan **48 bidak** di awal permainan (`96` bidak total di atas papan) dari **18 jenis `PieceType`** baku, yang terbagi ke dalam zona tengah klasik dan dua sayap penuh (`A–X`):

| Zona Papan | Kolom | Baris (P1 / P2) | Komposisi Bidak per Pemain | Jumlah |
| --- | --- | --- | --- | --- |
| **Inti Catur Klasik (Belakang)** | `I–P` (8 kolom tengah) | Baris `1` / Baris `24` | `R`, `N`, `B`, `Q`, `K`, `B`, `N`, `R` (1 Raja, 1 Menteri, 2 Benteng, 2 Gajah, 2 Kuda) | 8 |
| **Inti Catur Klasik (Depan)** | `I–P` (8 kolom tengah) | Baris `2` / Baris `23` | 8 Pion Klasik | 8 |
| **Barisan Depan Sayap** | `A–H` (8 kiri) & `Q–X` (8 kanan) | Baris `2` / Baris `23` | 16 Pion Sayap (8 sayap kiri, 8 sayap kanan) | 16 |
| **Baris Belakang Sayap** | `A–H` (8 kiri) & `Q–X` (8 kanan) | Baris `1` / Baris `24` | 16 Bidak Spesialis & *High-Stakes* | 16 |
| **TOTAL PER PEMAIN** | `A–X` (24 kolom penuh) | Baris `1–2` / `23–24` | 24 Pion + 24 Baris Belakang | **48** |

### Susunan Baku Baris Belakang (`A–X`)

* **Sayap Kiri (`A–H`):** `A`: **Ninja** (`NJ`), `B`: **Teleporter** (`TP`), `C`: **Aegis** (`AE`), `D`: **Banker** (`BK`), `E`: **Sniper** (`SN`), `F`: **Nuclear Bomb** (`NK`), `G`: **Godzilla** (`EG`/`EGGS`), `H`: **Wizard** (`WZ`).
* **Tengah Klasik (`I–P`):** `I`: **Rook** (`R`), `J`: **Knight** (`N`), `K`: **Bishop** (`B`), `L`: **Queen** (`Q`), `M`: **King** (`K`), `N`: **Bishop** (`B`), `O`: **Knight** (`N`), `P`: **Rook** (`R`).
* **Sayap Kanan (`Q–X`):** `Q`: **Lawyer / Pengacara** (`LW`), `R`: **Gambler** (`GM`), `S`: **Saboteur** (`SB`), `T`: **Mimic** (`MM`), `U`: **Banker** (`BK`), `V`: **Aegis** (`AE`), `W`: **Teleporter** (`TP`), `X`: **Ninja** (`NJ`).

### Daftar Lengkap 16 Bidak Spesialis per Pemain (12 Tipe Spesialis + 6 Tipe Klasik = 18 `PieceType`)

1. **Banker** — 2 bidak
2. **Aegis** — 2 bidak
3. **Teleporter** — 2 bidak
4. **Ninja** — 2 bidak
5. **Sniper** — 1 bidak
6. **Nuclear Bomb** — 1 bidak
7. **Godzilla** — 1 bidak
8. **Wizard** — 1 bidak
9. **Pengacara (`LAWYER`)** — 1 bidak
10. **Gambler** — 1 bidak
11. **Saboteur** — 1 bidak
12. **Mimic** — 1 bidak

*(Catatan Implementasi: Tata letak awal lengkap 48 bidak per pemain dikonfigurasi melalui `src/config/boardPreset.ts` dengan prinsip simetri sayap kiri-kanan untuk unit berpasangan `NINJA`, `TELEPORTER`, `AEGIS`, dan `BANKER`.)*

---

## 3. Aturan Ekonomi & Sumber Daya (Koin Banker)

* **Penyimpanan Terdesentralisasi:** Koin **tidak** disimpan di kas global pemain, melainkan melekat secara individual pada masing-masing unit **Banker** (`banker.coins`).
* **Cara Memperoleh Koin:** Setiap kali **Banker** memakan bidak lawan (atau saat **Gambler** memenangkan taruhan menggunakan dana dari **Banker** tersebut), saldo koin ditambahkan ke unit **Banker** yang bersangkutan.
* **Pembayaran Skill:** Untuk mengaktifkan skill yang membutuhkan biaya koin (**Wizard**, **Godzilla**, **Nuclear Bomb**, **Gambler**, **Saboteur**), pemain memilih satu unit **Banker** yang masih hidup dengan saldo mencukupi untuk mendanai aksi tersebut.
* **Transfer Saat Gugur:** Jika sebuah unit **Banker** dimakan oleh **Pengacara (`LAWYER`)** lawan, seluruh saldo koin yang tersimpan di **Banker** tersebut disita: jika pemilik Pengacara memiliki **tepat 1 Banker** yang masih hidup, koin langsung otomatis ditransfer ke Banker tersebut; jika memiliki **2 Banker** yang masih hidup, pemain **memilih** apakah koin diarahkan ke **Banker 1** atau **Banker 2**; dan jika tidak ada Banker milik sendiri yang masih hidup, koin tetap hangus dari tangan lawan. Jika **Banker** mati oleh sebab lain (ledakan, ranjau, tembakan Sniper, atau dimakan bidak lain), koin di dalamnya hangus.
* **Kalibrasi Nilai:** Seluruh angka nominal biaya dan hadiah koin disimpan dalam `balanceConfig.ts` agar dapat diubah secara *real-time* selama *playtest*.

---

## 4. Spesifikasi Baku Seluruh Bidak

### A. Inti Catur Klasik & Pion (32 Bidak: 8 Klasik + 24 Pion)

* **Raja, Menteri, Benteng, Gajah, Kuda (8 bidak):** Mengikuti aturan gerak dan makan catur standar. **Raja** dan **Menteri** diklasifikasikan sebagai **"The Holy Piece"** (kebal terhadap *Necromancy* Wizard, tidak dapat ditiru oleh *Mimic*, dan tidak dapat dimakan langsung oleh serangan reguler *Saboteur*).
* **Pion Klasik (8 bidak) & Pion Sayap (16 bidak, total 24 Pion di baris `2` / `23` kolom `A–X`):** Mengikuti aturan gerak maju 1 petak (atau 2 petak pada langkah pertama dari posisi awal), makan diagonal 1 petak ke depan, dan promosi standar saat mencapai baris ujung lawan (`baris 24` untuk P1, `baris 1` untuk P2).

---

### B. Bidak Ekonomi, Pertahanan & Utilitas (8 Bidak)

#### 1. Banker (2 Bidak per Pemain)

* **Moveset & Attack:** Bergerak dan memakan secara diagonal tanpa batas jarak (seperti Gajah) **DITAMBAH** kemampuan melangkah dan memakan bidak lawan mana pun yang berada di area sekitar posisinya (contoh: dari `B2`, mencakup area `A1` hingga `C5` relatif sesuai grid jangkauan lokal).
* **Mekanika Ekonomi:** Menghasilkan koin setiap kali mengeksekusi eliminasi bidak lawan dan menjadi dompet utama tim.

#### 2. Aegis (2 Bidak per Pemain)

* **Moveset & Attack:** Melangkah 1 petak ke 8 arah (ortogonal & diagonal) dan memakan bidak lawan pada petak tujuan tersebut.
* **Power Pasif (*Absolute Barrier*):**
* Selama **Raja** pemilik masih hidup dan berada di jangkauan perlindungan/papan sesuai aturan aktivasi, **Aegis** bertindak sebagai perisai mutlak terhadap efek pemusnah area/garis (**Nuclear Bomb**, sapuan **Godzilla**, dan ranjau **Saboteur**).
* **Sifat Dua Arah (*Double-Edged Shield*):** **Aegis** (baik milik sendiri maupun milik lawan) memblokir dan me-*nullify* sapuan garis **Godzilla** maupun gelombang ledakan di jalurnya. Lawan dapat memanfaatkan posisi **Aegis** milikmu sebagai tameng berlindung.



#### 3. Teleporter (2 Bidak per Pemain)

* **Moveset & Attack:** Melangkah 1 petak ke 8 arah (ortogonal & diagonal).
* **Power Aktif (*Emergency Extraction*):**
* Menghabiskan 1 *turn* untuk memindahkan **Raja** sendiri dari posisi berbahaya ke titik aman di sekitar posisi **Teleporter** yang dipilih.
* **Syarat Kedekatan (*Adjacent 1-Square Rule*):** **Teleporter** **hanya dapat** mengaktifkan *Emergency Extraction* apabila posisinya **bersebelahan langsung (jarak 1 petak / *Chebyshev distance* 1)** dengan **Raja** kawan. **Teleporter** yang berada lebih jauh dari 1 petak tidak dapat menarik Raja dari jarak jauh dan tidak dapat menyelamatkan Raja dari *Check*.
* **Aturan Penguncian Titik Terdekat:** Sistem mengunci target pendaratan ke **titik/pion terdekat yang diukur berdasarkan jarak geometris/langkah terpendek dari posisi unit Teleporter itu sendiri**. Jika petak persis di titik acuan terisi, sistem mencari petak kosong terdekat di sekeliling **Teleporter** tersebut.



#### 4. Pengacara (1 Bidak per Pemain)

* **Moveset & Attack:** Melangkah 1 hingga 2 petak secara ortogonal atau diagonal (tanpa melompati bidak lain) dan memakan bidak lawan di petak tujuan.
* **Power Pasif (*Asset Seizure*):**
* Apabila **Pengacara** berhasil memakan **Banker** lawan, seluruh akumulasi koin di dalam **Banker** tersebut disita sepenuhnya:
  - Jika pemain pemilik **Pengacara** memiliki **1 Banker** yang masih hidup, koin sitaan **otomatis** masuk ke Banker tersebut tanpa perlu dialog tambahan.
  - Jika pemain pemilik **Pengacara** memiliki **2 Banker** yang masih hidup, pemain **memilih/mengarahkan** koin sitaan ke **Banker 1** atau **Banker 2** (dicatat deterministik pada `MoveLogEntry` dan `snapshotAfter`).
  - Jika tidak ada **Banker** sendiri yang tersisa, koin hangus dari tangan lawan.



#### 5. Wizard (1 Bidak per Pemain)

* **Moveset & Attack:** Melangkah 1 hingga 2 petak ke 8 arah (ortogonal & diagonal) dan memakan bidak lawan di petak tujuan.
* **Power Aktif (*Necromancy*):**
* **Syarat Wajib:** **Wizard** harus sudah mengumpulkan minimal **5 *kill* (eliminasi bidak jenis apa pun)** selama pertandingan berlangsung **DAN** membayar biaya aktivasi sebesar **2.500 koin** dari **Banker**.
* **Efek:** Menghidupkan kembali 1 bidak kawan yang telah mati dan menempatkannya secara bebas (*free-placed*) di salah satu petak kosong dalam **radius 1 petak (8 arah) di sekeliling Wizard**.
* **Pengecualian Mutlak:** **Tidak dapat** menghidupkan kembali **Raja** maupun **Menteri** karena keduanya berstatus *"The Holy Piece"*.



---

### C. Bidak Serangan Khusus & Pemusnah Massal (5 Bidak)

#### 6. Ninja (2 Bidak per Pemain)

* **Moveset:** Bergerak dan memakan secara diagonal (seperti Gajah) dengan batas jangkauan maksimal **8 langkah diagonal** dari titik posisi saat ini (`ninjaMaxRange: 8`, misal dari `A1` maksimal ke `I9`).
* **Aturan Lompat & Makan:**
* **Ninja** dapat **melompati** bidak lain (kawan maupun lawan) di sepanjang jalur diagonalnya.
* **Anti-Slash:** **Ninja TIDAK memakan/menebas** bidak mana pun yang dilompati di tengah jalur. Eliminasi hanya terjadi pada **1 bidak lawan yang berada tepat di petak tujuan akhir**.



#### 7. Sniper (1 Bidak per Pemain)

* **Moveset (Gerak & Makan 1 Turn):** Bergerak ke petak-petak di dalam **4 zona persegi panjang berukuran 3 × 3** yang berada relatif di arah **atas, bawah, kiri, dan kanan** dari posisi **Sniper** saat ini, **dengan titik pusat di tengah setiap zona `3 × 3` dikosongkan/dihilangkan** (membentuk pola gabungan dua huruf `L` berbalik arah dengan lubang di tengah zona `3 × 3`, total 32 petak). **Sniper dapat sekaligus memakan bidak lawan** yang menempati petak valid dalam zona `3 × 3` berlubang tersebut dalam **1 *turn*** (tanpa lompat menebas).
* **Attack Set & *Line of Sight* (LoS) Ranged:**
* Jangkauan tembak maksimum adalah **9 langkah** (`sniperMaxRange: 9`, mencakup area `9` langkah ke **8 arah**: 4 ortogonal dan 4 diagonal dari titik **Sniper**, misal dari `A1` maksimal ke `J1`, `A10`, dan `J10`).
* **Pemisahan Turn:** Bergerak/makan jarak dekat di zona `3 × 3` menghabiskan **1 *turn***, menembak jarak jauh (*LoS*) menghabiskan **1 *turn***. Tidak dapat bergerak dan menembak jarak jauh dalam giliran yang sama.
* **Hukum Penghalang Pertama:** Tembakan mematuhi *Line of Sight* ortogonal dan diagonal. Tidak peduli berapa banyak bidak yang berbaris di jalur tembak, **bidak pertama yang menghalangi jalur tersebut (baik bidak lawan maupun bidak sendiri) otomatis menjadi target yang terkena dan mati**.



#### 8. Nuclear Bomb (1 Bidak per Pemain)

* **Moveset:** Melangkah 1 petak ortogonal (atas, bawah, kiri, kanan). Tidak dapat memakan bidak secara reguler.
* **Power Aktif (*5×5 Detonation*):**
* Menghabiskan 1 *turn* dan sejumlah koin **Banker** (kalibrasi awal: **4.000 koin**) untuk meledakkan diri di tempat.
* **Efek Ledakan:** Menghancurkan **seluruh bidak** (kawan, lawan, maupun **Nuclear Bomb** itu sendiri) dalam area **5 × 5 petak** yang berpusat di titik ledakan—**KECUALI**:
1. **Godzilla** (kebal total terhadap ledakan nuklir dan justru memicu perubahan fasenya).
2. Bidak yang terlindungi langsung oleh **Aegis** aktif.





#### 9. Godzilla (1 Bidak per Pemain)

* **Fase 1 — *Eggs* (Status Awal):**
* Bergerak **1 petak** ke 8 arah, **tidak dapat memakan** bidak apa pun, dan kebal terhadap ledakan **Nuclear Bomb**.
* **Pemicu Evolusi:** Ketika **Godzilla** terkena area ledakan **Nuclear Bomb** (milik sendiri maupun lawan), ia langsung berevolusi menjadi Fase 2 (*Awakened*).


* **Fase 2 — *Awakened*:**
* Bergerak **1 hingga 2 petak** ke 8 arah dan dapat memakan bidak lawan di petak tujuan.
* **Power Aktif (*Atomic Line Sweep*):** Menghabiskan 1 *turn* dan membayar **5.000 koin** dari **Banker** untuk menembakkan sapuan energi lurus ke **1 arah pilihan pemain** (**atas, bawah, kiri, atau kanan** dari posisi Godzilla).
* **Dampak Sapuan:** Bersifat tanpa pandang bulu di sepanjang 1 arah yang dipilih—**seluruh bidak** (milik lawan maupun milik sendiri) di jalur sapuan tersebut terbakar dan mati, **kecuali** jika jalur mengenai/terhalang **Aegis** (baik **Aegis** milik sendiri maupun milik lawan) yang men-nullify/menghentikan sapuan dan melindungi unit di bawah auranya.



---

### D. Bidak High-Stakes & Blunder (3 Bidak)

#### 10. Gambler (1 Bidak per Pemain)

* **Moveset & Attack Dasar:** Melangkah 1 petak ke 8 arah (ortogonal & diagonal) dan memakan bidak lawan di petak tujuan.
* **Power Aktif (*High-Stakes Wager*):** Menghabiskan 1 *turn* dengan menarik dana taruhan dari **Banker**:
1. ***Wager Dash* (Taruhan 1.000 koin):** Meluncur lurus (ortogonal/diagonal, tanpa melompat) sejauh maksimal **6 petak**.
* **Menang:** Jika mendarat tepat untuk memakan bidak lawan di ujung jalur, taruhan kembali + bonus **1.500 koin** masuk ke **Banker**.
* **Blunder/Kalah:** Jika mendarat di petak kosong, **1.000 koin hangus** dari permainan dan **Gambler** tertahan di posisi terbuka.


2. ***All-In Strike* (Taruhan 2.000 koin):** Menyerang target lawan dalam radius **2 petak** (tanpa melompati penghalang).
* **Menang:** Target mati dan **Banker** menerima pengembalian **modal 2.000 + profit 2.000 = 4.000 koin**.
* **Blunder/Kalah:** Jika jalur terhalang atau gagal mengeksekusi, **2.000 koin hangus** dan **Gambler** terkena status ***Exhausted*** (tidak dapat bergerak/menyerang pada *turn* berikutnya).





#### 11. Saboteur (1 Bidak per Pemain)

* **Moveset & Attack Dasar:** Melangkah **1 hingga 2 petak ortogonal** (tanpa melompat) dan memakan bidak lawan di petak tujuan (tidak dapat memakan **Raja** atau **Menteri** secara reguler).
* **Power Aktif (*Plant Hidden Mine*):**
* Menghabiskan 1 *turn* dan **800 koin** dari **Banker** untuk menanam **1 ranjau tersembunyi** pada petak kosong dalam radius **2 petak** dari posisinya.
* **Batas Aktif:** Maksimal **3 ranjau aktif** per pemain di papan. Menanam ranjau ke-4 otomatis menghanguskan ranjau pertama tanpa ledakan.
* **Visibilitas:** Hanya terlihat oleh pemiliknya (dan di *Debug X-Ray Mode*).


* **Mekanika Ledakan (1 × 1):**
* Meledak seketika saat bidak mana pun (lawan **maupun sendiri**) berhenti di petak ranjau tersebut.
* Bidak non-Raja yang menginjaknya **langsung mati** (termasuk **Banker**, **Wizard**, atau **Ninja** milik sendiri jika salah langkah).
* Jika **Raja** menginjak ranjau: **Raja** tidak mati instan, melainkan terdorong mundur 1 petak ke arah asal dan terkena status ***Shocked*** (tidak bisa menggunakan **Teleporter** selama 1 *turn*).
* Ranjau tidak berdampak pada petak yang dilindungi **Aegis**.



#### 12. Mimic (1 Bidak per Pemain)

* **Moveset & Attack Dasar (State Awal):** Melangkah **1 petak ke 8 arah (ortogonal & diagonal)** dan memakan bidak lawan di petak tujuan.
* **Power Pasif (*Direct Moveset Mimicry*):**
* Setiap kali **Mimic** berhasil memakan bidak lawan, ia **secara langsung mengadopsi *moveset* dasar** dari bidak yang dimakannya tersebut.
* **Pemisahan *Moveset* vs *Power/Attack Range*:** **Mimic** **HANYA** menyalin cara berpindah petak (*moveset*), **BUKAN** *attack range* jarak jauh, *line of sight* tembakan, maupun *skill/power* khusus bidak mangsa.
* *Contoh Baku:* Jika **Mimic** memakan **Sniper**, **Mimic** hanya mengadopsi pola gerak **4 zona persegi panjang 3 × 3 berlubang tengah**, **bukan** serangan jarak jauh 9 langkah atau *Line of Sight* milik **Sniper**.


* **Pengecualian:** Tidak dapat memakan/meniru *moveset* **Raja** maupun **Menteri** (*The Holy Piece*).
* **Aturan Baku *Mimic vs Mimic*:** Jika **Mimic** memakan **Mimic** lawan, karena *moveset* dasar unit *Mimic* adalah gerak 1 petak ke 8 arah, maka *moveset* tiruan yang sedang aktif otomatis **di-reset kembali ke gerak awal (1 petak ke 8 arah)**.



---

## 5. Arsitektur Web Prototype (TypeScript)

Untuk mempercepat iterasi *balancing* dan eksekusi di Antigravity, aplikasi dibagi menjadi 3 modul terpisah:

### A. Struktur Data Inti (`types.ts`)

```typescript
export type PlayerId = 'P1' | 'P2';

export type PieceType =
  | 'KING' | 'QUEEN' | 'ROOK' | 'BISHOP' | 'KNIGHT' | 'PAWN'
  | 'BANKER' | 'AEGIS' | 'TELEPORTER' | 'NINJA' | 'SNIPER'
  | 'NUKE' | 'GODZILLA' | 'WIZARD' | 'LAWYER'
  | 'GAMBLER' | 'SABOTEUR' | 'MIMIC';

export interface Coord {
  col: number; // 0..23 (A..X)
  row: number; // 0..23 (1..24)
}

export interface Piece {
  id: string;
  owner: PlayerId;
  type: PieceType;
  pos: Coord;
  kills: number;
  coins?: number;               // Khusus BANKER
  godzillaPhase?: 'EGGS' | 'AWAKENED'; // Khusus GODZILLA
  mimicMoveset?: PieceType;     // Khusus MIMIC (default: 'MIMIC')
  statusEffects: ('EXHAUSTED' | 'SHOCKED')[];
}

export interface HiddenMine {
  id: string;
  owner: PlayerId;
  pos: Coord;
  plantedTurn: number;
}

```

### B. Sistem Analisa Langkah (*Move Analyzer* ala Chess.com)

Setiap aksi dicatat ke dalam `MoveLogEntry[]` beserta skor delta posisi & ekonomi (`evalDelta`):

* **`BRILLIANT` (`!!`):** Aksi berisiko tinggi atau menentukan kemenangan (*Checkmate*, *Gambler* menang taruhan besar, *Sniper* tembak celah sempit, *Mimic* menelan unit mobilitas tinggi, atau *Aegis* memblokir sapuan *Godzilla*) yang membalikkan selisih nilai papan & koin secara signifikan.
* **`BEST` / `GOOD` (`!` / `✓`):** Langkah optimal yang mengamankan **Banker**, memperluas kontrol area, memenangkan pertukaran bidak, atau mengeksekusi **Nuclear Bomb** untuk membangkitkan **Godzilla** ketika *playfield* sudah siap (kas Banker cukup untuk *Sweep*, jalur sapuan terbuka, dan Raja/unit kunci aman).
* **`INACCURACY` (`?!`):** Langkah pasif yang membuang tempo/koin tanpa dampak strategis jelas, atau detonasi **Nuclear Bomb** tanpa korban lawan yang membangkitkan **Godzilla** (`EGGS` → `AWAKENED`) terlalu dini (*early game*) tanpa mengorbankan unit penting kawan serta menjaga keamanan Raja/Banker.
* **`MISTAKE` (`?`):** Menempatkan unit penting di garis *Line of Sight* **Sniper** / jangkauan sergap **Ninja**, atau membangkitkan **Godzilla** dengan **Nuclear Bomb** tanpa dukungan *playfield* (mengorbankan unit kunci kawan atau meninggalkan **Banker**/jalur tidak siap).
* **`BLUNDER` (`??`):** Menginjak ranjau **Saboteur** sendiri, membiarkan **Banker** disita **Pengacara**, gagal taruhan *All-In* **Gambler** hingga *exhausted*, membiarkan Raja dalam ancaman berat, atau membakar **Nuclear Bomb** yang mengorbankan unit kunci sekaligus meninggalkan **Banker**/Raja kritis.
* **Time-Travel Replay:** Mengklik entri mana pun di *Move Log* memuat ulang *snapshot state* pada *turn* tersebut untuk inspeksi (termasuk status `inCheck`, `gameOver`, dan `winReason`).

### C. Spesifikasi Admin & Debug Panel

Panel kontrol samping (*collapsible*) khusus selama masa *playtest*:

1. **Board Overlay Toggles:**
* *Show Legal Moveset* (menampilkan kotak `3×3` Sniper, diagonal `8×8` Ninja, radius lokal Banker, dan *moveset* aktif Mimic).
* *Show Sniper LoS Rays* (garis pandang 8 arah beserta titik bidak penghalang pertama yang akan terkena tembak).
* *X-Ray Mines* (menampilkan seluruh ranjau tersembunyi **Saboteur** milik P1 & P2 beserta urutan tanamnya).


2. **Economy & State Injector:**
* Input langsung untuk menambah/mengurangi koin pada unit **Banker** mana pun (mempercepat uji coba *Wizard* 2.500 koin & *Godzilla* 5.000 koin).
* Toggle manual fase **Godzilla** (`EGGS` ↔ `AWAKENED`), jumlah *kill* **Wizard**, dan status *moveset* **Mimic**.


3. **Sandbox Manipulation:**
* *Teleport/Spawn* bidak bebas di grid `24×24`, hapus bidak, *Undo/Redo* tanpa batas, dan tombol *Export/Import Match JSON* untuk menyimpan skenario *bug* atau *blunder* ekstrem.



---

## 6. Parameter Kalibrasi Awal (`balanceConfig.ts`)

| Parameter | Nilai Awal | Catatan Kalibrasi |
| --- | --- | --- |
| **Koin per *Kill* Banker** | `500 koin` | Dapat diskalakan berdasarkan kelas bidak yang dimakan |
| **Biaya *Necromancy* Wizard** | `2.500 koin` + min. `5 kills` | Dilarang membangkitkan *Raja* & *Menteri* |
| **Biaya Detonasi *Nuclear Bomb*** | `4.000 koin` | Ledakan area `5 × 5`, memicu *Godzilla Awakened* |
| **Biaya Sapuan *Godzilla Awakened*** | `5.000 koin` | 1 arah pilihan pemain (atas/bawah/kiri/kanan), terhenti oleh *Aegis* dua arah |
| **Taruhan *Gambler* (*Dash* / *All-In*)** | `1.000` / `2.000 koin` | Dash: modal kembali + `1.500` bonus; All-In: `2.000` modal + `2.000` profit = `4.000` koin; gagal = hangus + *Exhausted* |
| **Biaya Ranjau *Saboteur*** | `800 koin` | Maksimal `3` ranjau aktif per pemain di papan |

---

Dokumen spesifikasi **CheckMad** ini sudah siap langsung dijadikan *prompt/blueprint* eksekusi pembuatan struktur proyek TypeScript dan antarmuka papan `24×24` di Antigravity.