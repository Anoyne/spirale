---
name: Playwright Nix lib paths
description: How to make Playwright's Chromium headless shell find X11/mesa libs in Replit's NixOS environment
---

Replit NixOS doesn't put Nix store libs in the dynamic linker cache. Playwright's Chromium binary fails with `libX11.so.6: cannot open shared object file` unless `LD_LIBRARY_PATH` is explicitly set to include Nix store paths.

**Fix:** At the top of `artifacts/api-server/src/lib/runner.ts`, an IIFE runs at module load time and prepends the Nix store `/lib` dirs to `process.env.LD_LIBRARY_PATH`. Because Playwright spawns Chromium as a child process, it inherits the env.

**Why:** `playwright install-deps` is blocked (needs sudo/apt). `nix-shell` sets NIX_LDFLAGS but doesn't put libs in LD_LIBRARY_PATH automatically. Manual LD_LIBRARY_PATH is the only approach that works.

**How to apply:** If Chromium breaks after a Nix update, run:
```bash
nix-build "<nixpkgs>" -A xorg.libX11 xorg.libXext xorg.libXcomposite xorg.libXdamage xorg.libXfixes xorg.libXrandr alsa-lib mesa-libgbm --no-out-link
```
to get fresh store hashes, then update the path list in runner.ts. The `filter(fs.existsSync)` call silently drops stale entries.

**Confirmed working Nix store paths (nixpkgs rev ~2025-2026):**
- libX11-1.8.12: `/nix/store/1nsvsrqp5zm96r9p3rrq3yhlyw8jiy91-libX11-1.8.12/lib`
- libXext-1.3.6: `/nix/store/0046rn5sgi6l38zl81bg2r02zlzxqqbc-libXext-1.3.6/lib`
- libxcb-1.17.0: `/nix/store/2y2hhlki6macaj9j1409q1j6i33l6igf-libxcb-1.17.0/lib`
- mesa-25.0.7: `/nix/store/cpwib3zazj49fm0y04y53w4xkbqsgrgm-mesa-25.0.7/lib`
- mesa-libgbm-25.0.1: `/nix/store/wilz94hzz4q3fss6qvv625zvww4a6s4s-mesa-libgbm-25.0.1/lib`
- libglvnd-1.7.0: `/nix/store/7227amwg7k4sbl6mhglq17v5x5ki54ks-libglvnd-1.7.0/lib`
- libXcomposite-0.4.6: `/nix/store/4phl6z95v2i4525y0zpmi9v6ac0n4bx7-libXcomposite-0.4.6/lib`
- libXdamage-1.1.6: `/nix/store/h8143a07cf1vw41s49h0zahnq13zim94-libXdamage-1.1.6/lib`
- libXfixes-6.0.1: `/nix/store/94grp8dx897wmf0x3azpdbgzj3krz7v5-libXfixes-6.0.1/lib`
- libXrandr-1.5.4: `/nix/store/5fcbi2lycw2hz7rbn3nl5nrhhk2ki8dd-libXrandr-1.5.4/lib`
- alsa-lib-1.2.13: `/nix/store/yw5xqn8lqinrifm9ij80nrmf0i6fdcbx-alsa-lib-1.2.13/lib`
