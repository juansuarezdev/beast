#!/bin/sh
# Genera las capturas PNG (393x852 @2x). Uso: ./capturar.sh  (CHROME=ruta para otro navegador)
set -eu
cd "$(dirname "$0")"
CHROME="${CHROME:-$(ls -d "$HOME"/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1)}"
[ -x "$CHROME" ] || { echo "No hay Chromium ejecutable; usa CHROME=ruta" >&2; exit 1; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

shot() { # nombre pantalla desplazamiento
  "$CHROME" --headless --hide-scrollbars --force-device-scale-factor=2 --window-size=393,852 \
    --screenshot="$tmp/$1.png" "file://$PWD/index.html?s=$2&y=$3"
  [ -s "$tmp/$1.png" ] || { echo "Captura no generada: $1" >&2; exit 1; }
  mv "$tmp/$1.png" "$1.png"
}

shot 01-inicio inicio 0
shot 02-inicio-ejercicios inicio 470
shot 03-inicio-completado inicio-completado 0
shot 04-inicio-peso inicio-peso 0
shot 04b-inicio-objetivos inicio-objetivos 0
shot 05-sesion-pendiente sesion 0
shot 06-sesion-descanso sesion-descanso 0
shot 07-sesion-listo sesion-listo 0
shot 08-sesion-final sesion-final 0
ls ./*.png
