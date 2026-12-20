<p align="center">
  <img src="../../docs/assets/logo.svg" alt="Friday" width="72" />
</p>

<h1 align="center">Friday Code</h1>

<p align="center">
  <strong>Satu aplikasi untuk semua agent coding kamu.</strong><br/>
  Claude Code, Codex, Cursor, dan 19 lainnya, pakai langganan yang sudah kamu bayar. Jalankan berdampingan, atau serahkan satu pekerjaan ke mereka: mereka membaginya, saling me-review hasil kerja, dan mengambil alih saat kuota salah satunya habis. Gratis dan open source, berjalan di komputermu sendiri.
</p>

<p align="center"><sub><a href="../../README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.vi.md">Tiếng Việt</a> · <b>Bahasa Indonesia</b> · <a href="README.es.md">Español</a> · <a href="README.pt-BR.md">Português</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.ru.md">Русский</a></sub></p>

<p align="center"><sub>Diterjemahkan dari README bahasa Inggris. Jika ada perbedaan, versi bahasa Inggris adalah yang paling baru.</sub></p>

<p align="center">
  <a href="https://github.com/splashxmoon/friday-code/stargazers"><img src="https://img.shields.io/github/stars/splashxmoon/friday-code?style=flat&label=%E2%98%85&color=08C" alt="Bintang GitHub" /></a>
  <img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="Lisensi: MIT" />
  <img src="https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-4493F8?style=flat" alt="macOS, Windows, dan Linux" />
  <a href="https://github.com/splashxmoon/friday-code/actions/workflows/ci.yml"><img src="https://github.com/splashxmoon/friday-code/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
</p>

<p align="center">
  <a href="https://github.com/splashxmoon/friday-code/releases/latest/download/Friday-arm64.dmg"><b>Mac (Apple silicon)</b></a> ·
  <a href="https://github.com/splashxmoon/friday-code/releases/latest/download/Friday-x64.dmg"><b>Mac (Intel)</b></a> ·
  <a href="https://github.com/splashxmoon/friday-code/releases/latest/download/Friday-Setup.exe"><b>Windows</b></a> ·
  <a href="https://github.com/splashxmoon/friday-code/releases/latest/download/Friday-x86_64.AppImage"><b>Linux</b></a>
  <br/>atau, dengan Node.js 22: <code>npx github:splashxmoon/friday-code</code>
</p>

<p align="center"><sub>Kalau Friday menghemat waktumu, satu ⭐ membantu orang lain menemukannya. Mau ikut membangun? <a href="#contributing">Mulai di sini</a>.</sub></p>

<p align="center">
  <img src="../../docs/assets/site/hero.png" alt="Friday pada contoh proyek storefront: thread checkout-v2 dengan tim beranggotakan tiga agent, Amp dan Claude Code 2 sedang bekerja sementara Codex menjawab apakah 3-D Secure sudah dicakup test, dan panel Agents menampilkan siapa yang sudah selesai dan siapa yang masih bekerja" width="960" />
</p>

Anggap saja ini grup chat sekaligus papan tugas untuk para agent coding AI kamu.

- **Mereka saling ngobrol.** Para agent saling berkirim pesan saat bekerja: memberi tahu soal rename, bertanya, lalu menjawab. Kamu bisa melihat semua pesannya.
- **Mereka berbagi tugas.** Satu agent mengubah pekerjaan jadi papan tugas bersama; agent lain mengambil bagian yang cocok, masing-masing di salinan repo sendiri, jadi tidak ada yang saling menimpa.
- **Mereka saling mengecek.** Tugas yang selesai dicek oleh agent lain (pakai model berbeda kalau ada yang luang), lalu kamu tinggal baca diff-nya, kasih catatan di baris mana pun, dan commit.

Dan saat kuota pemakaian satu agent habis, agent lain mengambil alih tugasnya lengkap dengan catatan apa yang sudah dikerjakan.

<table>
<tr>
<td width="50%"><img src="../../docs/assets/site/talk.png" alt="Claude Code menanyakan ke Codex apakah alur 3-D Secure pada checkout-v2 sudah dicakup test, dan jawaban Codex muncul di chat" /></td>
<td width="50%"><img src="../../docs/assets/site/board.png" alt="Daftar tugas tim: Cursor dan Kilo sedang mengerjakan guest checkout dan jeda 3-D Secure, empat tugas lain antre berikutnya, masing-masing menunggu tugas sebelumnya" /></td>
</tr>
<tr>
<td width="50%" valign="top"><sub><b>Mereka saling ngobrol.</b> Satu agent menanyakan temuan agent lain dan langsung mendapat jawabannya di chat.</sub></td>
<td width="50%" valign="top"><sub><b>Mereka berbagi tugas.</b> Setiap tugas, siapa yang memegang, dan sejauh mana progresnya, semua di satu papan.</sub></td>
</tr>
<tr>
<td width="50%"><img src="../../docs/assets/site/review.png" alt="Friday IDE: self-review untuk checkout.ts dengan bug yang sudah diperbaiki tampil sebagai catatan di baris 12 dan kartu review: tiga diperbaiki, satu untuk kamu" /></td>
<td width="50%"><img src="../../docs/assets/site/own-copy.png" alt="Menambahkan Kilo ke repo storefront pada worktree dan branch miliknya sendiri" /></td>
</tr>
<tr>
<td width="50%" valign="top"><sub><b>Mereka saling mengecek.</b> Satu agent me-review perubahan dan menaruh temuannya langsung di baris kode sebelum kamu membacanya.</sub></td>
<td width="50%" valign="top"><sub><b>Masing-masing di salinan sendiri.</b> Setiap agent mendapat worktree dan branch sendiri, jadi tidak ada yang saling menimpa.</sub></td>
</tr>
</table>

### Engineer AI pribadimu

Friday bekerja layaknya engineer AI pribadimu, satu untuk tiap proyek (di aplikasi disebut Captain proyek). Bilang saja apa yang kamu mau. Ia menyusun rencana, menempatkan agent di tiap langkah, dan mengawal pekerjaan sampai tuntas: menjawab pertanyaan para agent atau bertanya ke kamu, mencoba ulang atau menyusun ulang rencana kalau ada langkah yang gagal, menggabungkan semua bagian, mengeceknya, lalu memberi tahu apa saja yang berubah. Setiap agent bekerja di salinan proyeknya sendiri, jadi tidak ada yang masuk ke foldermu sebelum dicek.

- **Kamu yang menentukan sejauh mana ia melangkah:** Ask first, Ask before bringing in, atau Run to ready. Saat target selesai, hasilnya bisa dibiarkan di foldermu, di-commit ke sebuah branch, di-push, atau dibuatkan pull request. Ia tidak pernah melakukan merge tanpa kamu.
- **Tetapkan target malam ini, baca laporannya besok pagi.** Ia menuliskan definisi selesai lebih dulu, bekerja dalam beberapa putaran sampai setiap kriteria terpenuhi, dan menjalankan pengecekan tiap kriteria sendiri. Kriteria tanpa bukti tidak akan pernah ditandai selesai.
- **Spesialis, bukan "Coder 2":** Architect, engineer Frontend, Backend, Security, Test dan QA, Code Reviewer, dan lainnya, masing-masing dengan brief sendiri. Langkah berisiko dicoba dua kali dengan tool berbeda, lalu reviewer memilih hasil yang lebih baik.

### Friday IDE

Editor, terminal, dan extension milikmu, dengan chat setiap agent tepat di sampingnya. Edit langsung di tempat dengan ⌘K, adu dua atau tiga tool coding untuk satu permintaan lalu ambil yang terbaik, dan dapatkan self-review sebelum membuka pull request.

<p align="center">
  <img src="../../docs/assets/site/ide.png" alt="Friday IDE: checkout.ts terbuka di editor, dan tiga tool coding diadu mengerjakan satu permintaan di chat sampingnya, masing-masing dengan tombol Compare dan Keep" width="960" />
</p>

## Mulai dalam lima menit

1. **Login ke satu tool coding** yang sudah kamu pakai, misalnya `claude auth login` atau `codex login`.
2. **Pasang Friday** lewat link unduhan di atas, atau jalankan `npx github:splashxmoon/friday-code` dengan Node.js 22.
3. **Buka aplikasinya.** Friday menampilkan daftar tool coding yang ditemukannya di komputermu.
4. **Mulai sesi** di repo kamu dan beri satu pekerjaan, atau serahkan seluruh tugas ke Friday dan biarkan ia menjalankan para agent kamu.
5. **Review perubahannya** dan simpan yang kamu suka.

Satu agent saja cukup untuk mulai. Tambahkan yang kedua kapan pun kamu ingin mereka berbagi tugas.

## Berjalan dengan agent yang sudah kamu bayar

Tanpa API key dan tanpa paket langganan baru: Friday menggerakkan tool coding yang sudah login di komputermu.

<table>
  <tr>
    <td align="center" width="120"><img src="../../docs/assets/tools/claude.svg" width="32" height="32" alt="" /><br /><sub>Claude Code</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/codex.svg" width="32" height="32" alt="" /><br /><sub>Codex</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/cursor.svg" width="32" height="32" alt="" /><br /><sub>Cursor</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/copilot.svg" width="32" height="32" alt="" /><br /><sub>GitHub Copilot</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/gemini.svg" width="32" height="32" alt="" /><br /><sub>Gemini CLI</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/antigravity.svg" width="32" height="32" alt="" /><br /><sub>Antigravity CLI</sub></td>
  </tr>
  <tr>
    <td align="center" width="120"><img src="../../docs/assets/tools/opencode.svg" width="32" height="32" alt="" /><br /><sub>OpenCode</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/devin.svg" width="32" height="32" alt="" /><br /><sub>Devin</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/junie.svg" width="32" height="32" alt="" /><br /><sub>Junie</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/kiro.svg" width="32" height="32" alt="" /><br /><sub>Kiro</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/droid.svg" width="32" height="32" alt="" /><br /><sub>Factory Droid</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/grok.svg" width="32" height="32" alt="" /><br /><sub>Grok Build</sub></td>
  </tr>
  <tr>
    <td align="center" width="120"><img src="../../docs/assets/tools/cline.svg" width="32" height="32" alt="" /><br /><sub>Cline</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/kilo.svg" width="32" height="32" alt="" /><br /><sub>Kilo</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/amp.svg" width="32" height="32" alt="" /><br /><sub>Amp</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/muse.svg" width="32" height="32" alt="" /><br /><sub>Muse Code</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/qwen.svg" width="32" height="32" alt="" /><br /><sub>Qwen Code</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/pi.svg" width="32" height="32" alt="" /><br /><sub>Pi</sub></td>
  </tr>
  <tr>
    <td align="center" width="120"><img src="../../docs/assets/tools/goose.svg" width="32" height="32" alt="" /><br /><sub>Goose</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/auggie.svg" width="32" height="32" alt="" /><br /><sub>Auggie</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/aider.svg" width="32" height="32" alt="" /><br /><sub>Aider</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/crush.svg" width="32" height="32" alt="" /><br /><sub>Crush</sub></td>
    <td align="center" width="120"><img src="../../docs/assets/tools/acp.svg" width="32" height="32" alt="" /><br /><sub>Agent ACP mana pun</sub></td>
  </tr>
</table>

## Gratis, dan di komputermu

Friday berlisensi MIT, tanpa akun dan tanpa model sendiri, serta hanya mendengarkan di `127.0.0.1`. Kode, prompt, dan file milikmu tidak pernah dikirim ke kami. Satu-satunya yang dikirim hanyalah beberapa hitungan pemakaian anonim yang bisa kamu matikan ([detail lengkapnya](#privacy)). Yang kami jual adalah [Friday Team](https://www.tryfridaywork.com), versi hosted untuk beberapa orang dalam satu sesi.

## Lainnya

<details>
<summary><b>Crew: rekan tim AI dengan memori</b></summary>

Simpan rekan tim AI di komputermu, masing-masing dengan nama, peran, memori, dan foldernya sendiri, berjalan di salah satu tool coding kamu. Beri crew satu target dan lead-nya akan merencanakannya di papan tugas, atau `@` salah satu dari mereka. Ada room dengan side thread, izin akses per rekan tim (Read only, Ask before changes, Full access), mode Away sampai waktu tertentu (rekan tim mencatat asumsi mereka dan ringkasannya menunggumu; berjalan selama komputermu menyala dan Friday aktif), tool cadangan saat kuota salah satunya habis, serta workflow yang digambarkan sebagai langkah-langkah. Sematkan para lead di bagian atas, kelompokkan crew ke dalam tim dengan warna dan lead masing-masing, lalu berikan workflow ke sebuah tim.

<img src="../../docs/assets/site/crew-room.png" alt="Sebuah crew room: Kit membangun halaman harga dan melapor kembali ke Nova dalam satu kartu, lalu Nova merangkumnya" width="960" />
</details>

<details>
<summary><b>Aturan, memori proyek, dan keamanan</b></summary>

- **Aturan yang selalu diingat:** bilang sekali saja ke agent "never touch the migrations" dan Friday akan menawarkannya sebagai aturan yang dipakai untuk mengecek pekerjaan semua agent berikutnya.
- **Memang sudah rusak dari awal?** Test yang gagal dijalankan ulang pada kode sebelum agent mulai bekerja, sehingga kegagalan lama ditandai sebagai masalah lama.
- **Memori proyek:** koreksi disimpan per repo, dan setiap agent yang mulai bekerja di sana langsung diberi tahu lebih dulu.
- **Hati-hati secara default:** sebelum perintah yang menghapus, deploy, publish, atau menginstal dijalankan, tombol utamanya adalah Don't. Rahasia (API key, token, URL webhook) disembunyikan di chat maupun panel Git.
</details>

<details>
<summary><b>Otomatisasi, Git, dan lainnya</b></summary>

- **Otomatisasi:** berdasarkan jadwal, webhook, saat sesi lain selesai, atau di GitHub (issue baru dengan label tertentu, pull request orang lain, check yang gagal di branch default); pakai satu tool atau beberapa tool yang berbagi kerja; berakhir dengan pull request untuk kamu review.
- **Deep Dive:** wiki untuk repository kamu dan peta kode yang mudah dibaca: setiap bagian tampil sebagai kotak seukuran kodenya, lengkap dengan apa yang ia pakai dan apa yang memakainya.
- **Tetap jalan saat laptop tidur:** di Settings › Other computers, tambahkan mesin Mac atau Linux yang bisa kamu akses lewat SSH lalu pilih *Run on its own*. Friday akan memasang dirinya sendiri di sana, berjalan sebagai service, dan terbuka di sini lewat SSH milikmu.
- **Git bawaan:** stage per hunk, commit, push, buka PR.
- **Friday Code:** agent bawaan Friday, berjalan pakai API key milikmu atau model lokal (Ollama, LM Studio, llama.cpp). Model lokal tidak pernah kehabisan context window: Friday mengenali batas ukurannya, menyesuaikan tiap permintaan, dan meringkas percakapan lama jadi ringkasan yang bisa kamu lihat atau batalkan.
- **Server MCP:** hubungkan satu layanan sekali saja dan Claude Code, Codex, Amp, serta tool ACP langsung mendapatkannya ([panduan](../../docs/mcp-servers.md)).
- **Biarkan agent lain memakai Friday:** Claude Code, Codex, atau MCP client mana pun di komputermu bisa memulai sesi Friday dan menyerahkan pekerjaan ke sana (`claude mcp add friday --scope user -- node ~/.friday/outside-mcp.mjs`).
- Live feed, rewind, preview dev server, terminal, ⌘K untuk segalanya, tema, notifikasi.
</details>

<details>
<summary><b>Detail instalasi: cara pasang dan login tiap tool, Homebrew, pengaturan</b></summary>

### Tool yang Didukung dan Cara Instalasi

<!-- Note: Install commands are duplicated from TOOL_INFO in src/types.ts. -->

| Tool | Instalasi | Login |
| :--- | :--- | :--- |
| **Claude Code** | **Windows:** `irm https://claude.ai/install.ps1 \| iex`<br>**Mac/Linux:** `curl -fsSL https://claude.ai/install.sh \| bash` | `claude auth login` |
| **Codex** | `npm install -g @openai/codex` | `codex login` |
| **Cursor** | **Windows:** `irm 'https://cursor.com/install?win32=true' \| iex`<br /> **Mac/Linux:** `curl https://cursor.com/install -fsS \| bash` | `cursor-agent login` |
| **GitHub Copilot** | `npm install -g @github/copilot` | `copilot login` |
| **Gemini CLI** | `npm install -g @google/gemini-cli` | jalankan `gemini` sekali lalu login |
| **Antigravity CLI** | **Windows:** `irm https://antigravity.google/cli/install.ps1 \| iex`<br>**Mac/Linux:** `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | jalankan `agy` sekali lalu login |
| **OpenCode** | `npm install -g opencode-ai` | `opencode auth login` |
| **Devin** | **Windows** `irm https://static.devin.ai/cli/setup.ps1 \| iex` <br> **Mac/Linux** `curl -fsSL https://cli.devin.ai/install.sh \| bash` | `devin auth login` |
| **Junie** | **Windows** `irm https://junie.jetbrains.com/install.ps1 \| iex` <br> **Mac/Linux** `curl -fsSL https://junie.jetbrains.com/install.sh \| bash` | Login langsung di layar pertamanya |
| **Kiro** | **Windows** `irm 'https://cli.kiro.dev/install.ps1' \| iex` <br> **Mac/Linux** `curl -fsSL https://cli.kiro.dev/install \| bash` | `kiro-cli login` |
| **Droid** | **Windows** `irm https://app.factory.ai/cli/windows \| iex` <br> **Mac/Linux** `curl -fsSL https://app.factory.ai/cli \| sh` | Login langsung di layar pertamanya |
| **Grok** | **Windows** `irm https://x.ai/cli/install.ps1 \| iex` <br> **Mac/Linux** `curl -fsSL https://x.ai/cli/install.sh \| bash` | `grok login` |
| **Cline** | `npm install -g cline` | `cline auth` |
| **Kilo** | `npm install -g @kilocode/cli` | `kilo auth login` |
| **Amp** | `npm install -g @ampcode/cli` | `amp login` |
| **Muse Code** | **Windows** `irm https://dev.meta.ai/install.ps1 \| iex` <br> **Mac/Linux** `curl -fsSL https://dev.meta.ai/install.sh \| sh` | `muse login` |
| **Qwen Code** | `npm install -g @qwen-code/qwen-code` | jalankan `qwen` sekali lalu login |
| **Pi** | `npm install -g @mariozechner/pi-coding-agent` | jalankan `pi` sekali lalu ketik `/login` (atau atur API key provider) |
| **Goose** | **Windows** `irm https://raw.githubusercontent.com/aaif-goose/goose/main/download_cli.ps1 \| iex` <br> **Mac/Linux** `curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh \| bash` | jalankan `goose configure` lalu pilih provider |
| **Auggie** | `npm install -g @augmentcode/auggie` | `auggie auth login` |
| **Aider** | **Windows** `powershell -ExecutionPolicy ByPass -c "irm https://aider.chat/install.ps1 \| iex"` <br> **Mac/Linux** `curl -LsSf https://aider.chat/install.sh \| sh` | atur API key provider (misalnya `ANTHROPIC_API_KEY`) |
| **Crush** | `npm install -g @charmland/crush` | `crush login` (atau API key provider) |
| **Agent ACP lainnya** | agent ACP mana pun | agent ACP mana pun |

### Aplikasi desktop

| | |
| --- | --- |
| Mac, Apple silicon | [Friday-arm64.dmg](https://github.com/splashxmoon/friday-code/releases/latest/download/Friday-arm64.dmg) |
| Mac, Intel | [Friday-x64.dmg](https://github.com/splashxmoon/friday-code/releases/latest/download/Friday-x64.dmg) |
| Windows | [Friday-Setup.exe](https://github.com/splashxmoon/friday-code/releases/latest/download/Friday-Setup.exe) |
| Linux | [Friday-x86_64.AppImage](https://github.com/splashxmoon/friday-code/releases/latest/download/Friday-x86_64.AppImage) (`chmod +x` dulu, lalu jalankan) |

Di Mac, kamu juga bisa memasangnya lewat Homebrew:

```bash
brew tap splashxmoon/friday-code https://github.com/splashxmoon/friday-code
brew trust splashxmoon/friday-code
brew install --cask friday
```

Semua versi tersedia di [halaman releases](https://github.com/splashxmoon/friday-code/releases). Aplikasi desktop ini adalah Friday dalam jendela sendiri, dengan server yang sama di dalamnya, hanya berjalan di `127.0.0.1`.

Aplikasi Mac sudah ditandatangani dan di-notarize oleh Apple, jadi langsung terbuka seperti aplikasi lainnya.

> [!NOTE]
> Installer Windows belum ditandatangani, jadi Windows akan bertanya sebelum menjalankannya pertama kali: pilih **More info**, lalu **Run anyway**.

### Dari terminal

Dengan Node.js 22 atau lebih baru serta Git:

```bash
npx github:splashxmoon/friday-code
```

Friday akan terbuka di browser pada `http://127.0.0.1:4321`. Untuk menyimpan salinan lokal:

```bash
git clone https://github.com/splashxmoon/friday-code
cd friday-code
npm install
npm start
```

| Pengaturan | Default | Fungsi |
| --- | --- | --- |
| `PORT` | `4321` | Alamat port tempat Friday berjalan, hanya di komputer ini. |
| `FRIDAY_HOME` | `~/.friday` | Lokasi penyimpanan sesi dan pengaturan kamu. |
| `--no-open` | | Mulai tanpa otomatis membuka browser. |
</details>

<details>
<summary id="privacy"><b>Privasi: apa saja yang dikirim</b></summary>

Friday hanya mendengarkan di `127.0.0.1`, sehingga perangkat lain di jaringanmu tidak bisa mengaksesnya, dan ia hanya melayani halamannya sendiri: permintaan dari situs lain, atau dari halaman yang sedang di-preview, langsung ditolak. Semua datanya disimpan di satu folder pada komputermu yang hanya bisa dibaca olehmu.

Tidak ada akun, dan kode, prompt, maupun file milikmu tidak pernah dikirim ke kami. Yang dikirim hanyalah beberapa hitungan pemakaian anonim supaya kami tahu apakah orang berhasil menjalankan Friday dan terus memakainya. Semuanya dikirim ke [PostHog](https://posthog.com) lewat HTTPS, dengan lokasi berbasis IP dan profil pengguna dimatikan; pengiriman yang gagal langsung dibuang. Seluruh kodenya ada di [`src/usage.ts`](../../src/usage.ts).

- Satu ID acak yang dibuat di komputermu untuk instalasi ini, tidak terhubung ke apa pun.
- Versi Friday, sistem operasimu (macOS, Windows, atau Linux) beserta arsitekturnya, dan apakah yang dijalankan adalah aplikasi desktop.
- Sekali sehari saat kamu membukanya: informasi bahwa kamu membukanya, nama tool coding yang ditemukan, dan berapa banyak yang sudah login.
- Setiap sesi yang dimulai, serta apakah itu sesi Code atau Crew.
- Masing-masing sekali saja: pertama kali sebuah tool coding siap dipakai, dan pertama kali seorang agent menyelesaikan satu giliran.

Tidak pernah dikirim: prompt, kode, nama atau path file, nama repository, alamat email, akun atau kredensial login, atau apa pun yang ditulis sebuah tool. Friday menanyakan soal hitungan ini di layar sambutan saat pertama dibuka (atau lewat catatan di sidebar kalau kamu melewati layar sambutan), dan tidak mengirim apa pun sebelum kamu menjawab. Untuk mematikannya, buka Settings › Data & backup › Share anonymous usage, atau set `FRIDAY_NO_TELEMETRY=1` maupun `DO_NOT_TRACK=1` di lingkungan tempat Friday berjalan.

Friday terhubung ke GitHub untuk pull request, issue, dan skill yang kamu tanyakan. Sisa kuota pemakaian tiap tool diambil langsung dari tool itu sendiri sebisa mungkin: Claude Code dari yang dilaporkannya saat berjalan (kredensial login-nya tidak pernah dibaca), Codex dari app server miliknya sendiri, Copilot lewat GitHub CLI kamu. Cursor tidak menyimpannya di komputer, jadi Friday mengirim permintaan yang sama seperti yang dikirim CLI Cursor, hanya ke server Cursor dan tidak ke mana-mana lagi. Untuk tool lain yang menyimpan kredensial login di komputermu (Kilo, OpenCode, Grok, Factory Droid, Antigravity, Cline, Amp, dan beberapa lainnya), Friday membacanya di sana hanya untuk menanyakan sisa kuota pemakaian ke server tool itu sendiri. Data tersebut tidak dikirim ke tempat lain, tidak pernah ke kami, dan tidak pernah masuk ke hitungan pemakaian. Friday tidak pernah mengganti akun yang sedang login di sebuah tool. Model yang kamu tambahkan di Settings › Your models dipanggil langsung dari komputermu, dan key-nya disimpan di sana serta hanya dikirim ke server model tersebut. Aplikasi desktop juga mengecek ke GitHub apakah ada rilis terbaru selama aplikasi terbuka (saat mulai, saat kamu kembali ke jendelanya, dan setiap sepuluh menit), mengunduhnya dari sana, lalu memasangnya saat kamu restart (`FRIDAY_NO_UPDATE_CHECK=1` mematikan pengecekan ini).

</details>

<details>
<summary><b>FAQ</b></summary>

**Bagaimana cara menjalankan Claude Code dan Codex bersamaan di satu proyek?**
Mulai sesi di repository kamu dengan salah satunya, lalu tambahkan yang lain dari bar agent di sesi tersebut. Masing-masing bisa bekerja di salinan repository sendiri (Git worktree), jadi mereka tidak saling menimpa, dan Friday menjaga mereka tetap saling berkomunikasi.

**Apakah ini framework multi-agent yang mengharuskan aku menulis kode?**
Tidak. Friday menggerakkan CLI coding yang sudah kamu pakai apa adanya. Tidak ada yang perlu ditulis: kamu cukup pilih tool-nya lalu berikan pekerjaannya.

**Bisakah aku mulai dengan satu agent saja?**
Bisa. Sesi dengan satu tool coding bekerja seperti tool itu sendiri, ditambah fitur review, Git, dan preview dari Friday di sekitarnya. Tambahkan agent kedua kapan saja kamu ingin mereka berbagi tugas.

**Apakah Friday bisa berjalan di repo yang sudah ada?**
Bisa. Arahkan sesi ke folder atau repository mana pun di komputermu. Setiap agent yang kamu tambahkan bisa bekerja di Git worktree miliknya sendiri, dan Friday tidak akan mengganti branch di folder yang masih punya perubahan belum di-commit tanpa sepengetahuanmu.

**Apakah aku perlu akun, server, atau langganan baru?**
Tidak. Friday berjalan di komputermu pada `127.0.0.1` tanpa akun, dan semua pekerjaan berjalan di tool coding yang sudah kamu login-kan.

**Bagaimana kalau suatu tool coding belum terpasang?**
Friday hanya memakai tool yang ditemukannya. Layar setup menampilkan tool mana saja yang sudah terpasang dan login, serta bisa membantu login untuk sisanya.

**Agent coding apa saja yang didukung?**
Claude Code, Codex, Cursor, GitHub Copilot, Gemini CLI, Antigravity CLI, OpenCode, Devin CLI, Junie, Kiro, Factory Droid, Grok Build, Cline, Kilo Code, Amp, Muse Code, Qwen Code, Pi, Goose, Auggie, Aider, Crush, serta agent mana pun yang mendukung Agent Client Protocol (ACP).

**Apakah Friday berbayar, atau memakai API key milikku?**
Friday gratis dan berlisensi MIT. Pekerjaan berjalan memakai paket dan akun login masing-masing tool, jadi tidak ada key yang perlu ditempel dan tidak ada biaya tambahan. Kalau kamu juga mau memakai Friday Code, agent bawaan Friday, berikan API key milikmu atau model lokal di Settings › Your models: nantinya ia berjalan menggunakan itu.

**Apa yang terjadi saat kuota pemakaian satu agent habis?**
Tugasnya otomatis dialihkan ke agent yang paling siap melanjutkannya, lengkap dengan catatan apa yang sudah dikerjakan dan diubah oleh agent pertama, jadi pekerjaan tetap jalan terus.

**Bisakah Friday menjalankan para agent saat aku sedang tidak di depan komputer?**
Bisa. Beri Friday satu target dan ia menjalankan para agent kamu sampai semua kriteria terpenuhi dan terverifikasi, dengan laporan yang sudah menunggumu. Otomatisasi juga bisa menjalankan tool coding sesuai jadwal, lewat webhook, saat sesi lain selesai, atau saat ada event GitHub, lalu membuka pull request untuk kamu review. Friday harus tetap berjalan untuk keduanya; supaya tetap jalan saat laptop tidur, jalankan Friday di mesin lain milikmu (Settings › Other computers).

**Apakah kodeku keluar dari komputer?**
Tidak lewat Friday. Ia berjalan di `127.0.0.1` tanpa akun; tool coding kamu tetap berkomunikasi dengan provider masing-masing seperti biasa. Satu-satunya yang Friday kirim ke kami adalah hitungan pemakaian anonim di bagian [Privasi](#privacy), yang tidak pernah menyertakan kode, dan bisa kamu matikan.
</details>

<a id="contributing"></a>
## Berkontribusi

Friday dibangun secara terbuka dan setiap pull request mendapat balasan dalam sehari. Tempat yang bagus untuk mulai:

- **Tambahkan tool coding.** Sebagian besar tool cuma butuh adapter pendek, dan [panduannya](../../docs/adding-a-coding-tool.md) membahasnya langkah demi langkah.
- **Buat paket instalasi.** [Scoop](https://github.com/splashxmoon/friday-code/issues/41) untuk Windows, [AUR](https://github.com/splashxmoon/friday-code/issues/40) untuk Arch.
- **Coba dan laporkan.** [AppImage Linux di distro kamu](https://github.com/splashxmoon/friday-code/issues/4), [login MCP di Windows dan Linux](https://github.com/splashxmoon/friday-code/issues/26).
- **Ada hal lain?** [Mulai di sini](https://github.com/splashxmoon/friday-code/issues/42), cek [good first issues](https://github.com/splashxmoon/friday-code/labels/good%20first%20issue), atau sampaikan ide di [Discussions](https://github.com/splashxmoon/friday-code/discussions).

Untuk build: `npm install`, `npm start` (atau `npm run desktop`), `npm test`. Sisanya ada di [CONTRIBUTING.md](../../CONTRIBUTING.md). Setiap catatan rilis mencantumkan ucapan terima kasih kepada para kontributornya.

Terima kasih kepada semua orang yang ikut membangun Friday:

<a href="https://github.com/splashxmoon/friday-code/graphs/contributors"><img src="https://contrib.rocks/image?repo=splashxmoon/friday-code" alt="Kontributor Friday" /></a>

Kalau Friday menghemat waktumu, satu ⭐ membantu developer lain menemukannya.

## Lisensi

[MIT](../../LICENSE)
