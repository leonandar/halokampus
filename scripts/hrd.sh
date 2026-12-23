#!/usr/bin/env bash
# Memasang dan merawat sistem HRD di server. Pemakaian: bash scripts/hrd.sh <pasang|admin|cadangkan|status|log>
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE=.env.hrd
dc() { docker compose --env-file "$ENV_FILE" -f docker/hrd.compose.yml "$@"; }
perlu_pasang() { [ -f "$ENV_FILE" ] || { echo "Belum dipasang. Jalankan: bash scripts/hrd.sh pasang <domain>" >&2; exit 1; }; }

case "${1:-}" in
  pasang)
    docker compose version >/dev/null 2>&1 || { echo "Docker dengan plugin compose belum terpasang." >&2; exit 1; }
    if [ ! -f "$ENV_FILE" ]; then
      domain="${2:-}"
      [[ "$domain" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Pemakaian: bash scripts/hrd.sh pasang hrd.domain-anda.ac.id" >&2; exit 1; }
      # Kunci baru pada data lama membuat data itu tidak terbuka, jadi berhenti bila volumenya sudah ada.
      if docker volume inspect hrd-fip_data >/dev/null 2>&1; then
        echo "Data HRD sudah ada tetapi $ENV_FILE hilang. Kembalikan $ENV_FILE beserta HRD_DATA_KEY dari salinannya." >&2; exit 1
      fi
      (umask 077; printf 'HRD_DOMAIN=%s\nHRD_DATA_KEY=%s\nHRD_BACKUP_PATH=%s\nHRD_BACKUP_KEEP=14\n' "$domain" "$(openssl rand -base64 32)" "$PWD/cadangan-hrd" > "$ENV_FILE")
      echo "Dibuat: $ENV_FILE. Simpan salinan HRD_DATA_KEY di tempat terpisah dari server dan cadangan."
    elif [ -n "${2:-}" ] && ! grep -qxF "HRD_DOMAIN=$2" "$ENV_FILE"; then
      echo "$ENV_FILE sudah memakai domain lain. Ubah HRD_DOMAIN di berkas itu bila memang ingin menggantinya." >&2; exit 1
    fi
    cadangan="$(sed -n 's/^HRD_BACKUP_PATH=//p' "$ENV_FILE")"
    mkdir -p "$cadangan"; chmod 700 "$cadangan"
    dc build hrd
    # Pembaruan dapat mengubah struktur basis data: cadangkan dulu bila versi lama sedang berjalan.
    if [ -n "$(dc ps -q --status running hrd)" ]; then dc exec -T hrd node --import tsx src/scripts/cadangkan.ts; fi
    dc run --rm --no-deps -T --user root --cap-add CHOWN --entrypoint chown hrd node:node /cadangan
    dc up -d --wait
    echo "Siap di https://$(sed -n 's/^HRD_DOMAIN=//p' "$ENV_FILE"). Bila baru pertama kali: bash scripts/hrd.sh admin" ;;
  admin)
    perlu_pasang
    read -rp "NIP admin: " nip; read -rp "Nama admin: " nama
    read -rsp "Kata sandi (minimal 10 karakter): " sandi; echo; read -rsp "Ulangi: " ulang; echo
    [ "$sandi" = "$ulang" ] || { echo "Kata sandi tidak sama." >&2; exit 1; }
    printf '%s' "$sandi" | dc exec -T hrd node --import tsx src/scripts/create-admin.ts "$nip" "$nama" ;;
  cadangkan) perlu_pasang; dc exec -T hrd node --import tsx src/scripts/cadangkan.ts ;;
  status) perlu_pasang; dc ps ;;
  log) perlu_pasang; dc logs --tail 100 -f ;;
  *) echo "Pemakaian: bash scripts/hrd.sh <pasang domain|admin|cadangkan|status|log>" >&2; exit 1 ;;
esac
