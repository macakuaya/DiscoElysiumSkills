#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  echo "Usage: $0 [pi|omp ...] [--link] [--force]"
  echo "Copies the Disco Elysium extension and skills into the pi and/or omp agent dir."
  echo "With --link, symlinks them to this repository instead."
  echo "With no agent names, installs for both."
}

agents=()
link_mode=0
force=0
for arg in "$@"; do
  case "$arg" in
    pi|omp) agents+=("$arg") ;;
    --link|-Link) link_mode=1 ;;
    --force|-Force) force=1 ;;
    -h|--help|/?)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      usage >&2
      exit 2
      ;;
  esac
done
if [ "${#agents[@]}" -eq 0 ]; then
  agents=(pi omp)
fi

link_path() {
  local src="$1"
  local dst="$2"
  if [ -L "$dst" ]; then
    local current
    current="$(readlink -f "$dst")"
    if [ "$current" = "$(readlink -f "$src")" ]; then
      echo "already linked: $dst"
      return
    fi
    if [ "$force" -eq 0 ]; then
      echo "refusing to replace $dst -> $current (use --force)" >&2
      return 1
    fi
    rm "$dst"
  elif [ -e "$dst" ]; then
    echo "refusing to replace existing path: $dst" >&2
    return 1
  fi
  mkdir -p "$(dirname "$dst")"
  ln -s "$src" "$dst"
  echo "linked: $dst -> $src"
}

prepare_copy_dir() {
  local dst="$1"
  if [ -L "$dst" ]; then
    if [ "$force" -eq 0 ]; then
      echo "refusing to replace symlink $dst (use --force)" >&2
      return 1
    fi
    rm "$dst"
  elif [ -e "$dst" ] && [ ! -d "$dst" ]; then
    echo "refusing to replace existing path: $dst" >&2
    return 1
  fi
  mkdir -p "$dst"
}

copy_dir_contents() {
  local src="$1"
  local dst="$2"
  mkdir -p "$dst"
  cp -R "$src/." "$dst/"
}

copy_extension_package() {
  local pkg="$1"
  local adapter_rel="$2"
  prepare_copy_dir "$pkg"
  mkdir -p "$pkg/$(dirname "$adapter_rel")"
  cp "$repo/$adapter_rel" "$pkg/$adapter_rel"
  copy_dir_contents "$repo/lib" "$pkg/lib"
  printf 'export { default } from "./%s";\n' "$adapter_rel" > "$pkg/index.ts"
  echo "copied: $pkg"
}

copy_skills() {
  local dst="$1"
  prepare_copy_dir "$dst"
  copy_dir_contents "$repo/skills" "$dst"
  echo "copied: $dst"
}

install_pi() {
  local agent="$HOME/.pi/agent"
  if [ "$link_mode" -eq 1 ]; then
    link_path "$repo/.pi/extensions/disco-elysium.ts" "$agent/extensions/disco-elysium.ts"
    link_path "$repo/skills" "$agent/skills"
  else
    copy_extension_package "$agent/extensions/disco-elysium" ".pi/extensions/disco-elysium.ts"
    copy_skills "$agent/skills"
  fi
}

install_omp() {
  local agent="$HOME/.omp/agent"
  if [ "$link_mode" -eq 1 ]; then
    link_path "$repo/.omp/extensions/disco-elysium.ts" "$agent/extensions/disco-elysium.ts"
    link_path "$repo/skills" "$agent/skills"
  else
    copy_extension_package "$agent/extensions/disco-elysium" ".omp/extensions/disco-elysium.ts"
    copy_skills "$agent/skills"
  fi
}

for agent in "${agents[@]}"; do
  case "$agent" in
    pi) install_pi ;;
    omp) install_omp ;;
  esac
done
