#!/bin/bash
# Renders and encodes every pottery film of the web app. Usage: build.sh hero|pieces [work dir]
# Needs Blender 5+, ffmpeg and cwebp. Finished clips are skipped, so an interrupted run can be started again.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../../apps/web/public/films"
what="${1:?hero or pieces}"
work="${2:-$(mktemp -d)}"
mkdir -p "$out/pieces" "$work"
blender="${BLENDER:-blender}"
# Safari takes the H.264 file; browsers without that decoder (plain Chromium) take VP9.
vp9() { ffmpeg -v error -y -i "$1" -an -c:v libvpx-vp9 -b:v 0 -crf "$3" -row-mt 1 -deadline good -cpu-used 2 -pix_fmt yuv420p "$2"; }
x264=(-an -c:v libx264 -profile:v high -preset slow -pix_fmt yuv420p -movflags +faststart)

if [ "$what" = hero ]; then
  i=0
  for clip in "clay 48" "throw 132" "dry 52" "paint 84" "glaze 44" "fire 60" "finish 60 --lead" "finish 120 --loop"; do
    set -- $clip
    i=$((i + 1))
    [ -d "$work/hero/$i" ] || echo "--kind vase --stage $1 --frames $2 ${3:-} --size 800x1000 --out $work/hero/$i"
  done > "$work/hero.txt"
  [ ! -s "$work/hero.txt" ] || "$blender" -b -P "$here/batch.py" -- "$work/hero.txt"
  h="$work/hero"
  in=()
  for i in 1 2 3 4 5 6 7; do in+=(-framerate 24 -i "$h/$i/%04d.png"); done
  # Clay to thrown pot is one continuous shot; the other joins are short dissolves.
  ffmpeg -v error -y "${in[@]}" -filter_complex "\
[0][1]concat=n=2:v=1,settb=1/24[a];[2]settb=1/24[c];[3]settb=1/24[d];[4]settb=1/24[e];[5]settb=1/24[f];[6]settb=1/24[g];\
[a][c]xfade=duration=0.42:offset=7.08[x1];[x1][d]xfade=duration=0.42:offset=8.83[x2];[x2][e]xfade=duration=0.33:offset=12.0[x3];\
[x3][f]xfade=duration=0.42:offset=13.42[x4];[x4][g]xfade=duration=0.42:offset=15.5,format=yuv420p" \
    "${x264[@]}" -crf 25 -g 48 "$out/hero.mp4"
  ffmpeg -v error -y -framerate 24 -i "$h/8/%04d.png" "${x264[@]}" -crf 23 -g 120 "$out/hero-turn.mp4"
  cwebp -quiet -q 82 "$h/1/0000.png" -o "$out/hero-start.webp"
  cwebp -quiet -q 84 "$h/8/0000.png" -o "$out/hero-end.webp"
  vp9 "$out/hero.mp4" "$out/hero.webm" 34
  vp9 "$out/hero-turn.mp4" "$out/hero-turn.webm" 32
  exit
fi

job() { # name, frames, render arguments
  [ -f "$out/pieces/$1.mp4" ] || [ -f "$work/pieces/$1/$(printf %04d $(($2 - 1))).png" ] ||
    echo "--out $work/pieces/$1 --size 480x600 --samples 24 --frames $2 $3"
}
for kind in vase bowl cup jar plate other; do
  for stage in "clay 48" "throw 84" "dry 48" "paint 66" "glaze 40" "fire 52"; do
    set -- $stage
    job "$kind-$1" "$2" "--kind $kind --stage $1"
  done
  for glaze in lam trang ngoc nau hoanau ran; do
    job "$kind-finish-$glaze" 44 "--kind $kind --stage finish --glaze $glaze"
  done
done > "$work/pieces.txt"
[ ! -s "$work/pieces.txt" ] || "$blender" -b -P "$here/batch.py" -- "$work/pieces.txt"
for dir in "$work"/pieces/*/; do
  name="$(basename "$dir")"
  ffmpeg -v error -y -framerate 24 -i "$dir/%04d.png" "${x264[@]}" -crf 26 "$out/pieces/$name.mp4"
  vp9 "$out/pieces/$name.mp4" "$out/pieces/$name.webm" 35
  case "$name" in
    *-finish-*) cwebp -quiet -q 80 "$dir/0043.png" -o "$out/pieces/$name.webp" ;;
  esac
done
