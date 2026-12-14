#!/bin/bash
# Bump the claude-accounts cask in the Homebrew tap after a release.
#   scripts/bump-tap.sh v1.3.3            update the cask and push to the tap's main
#   scripts/bump-tap.sh v1.3.3 --dry-run  show the diff only
# Needs gh (logged in; run `gh auth setup-git` once so git can push over https) and push access to the tap. Works on macOS and Linux.
set -euo pipefail

TAG="${1:?usage: scripts/bump-tap.sh v1.3.3 [--dry-run]}"
DRY="${2:-}"
REPO="${CLAUDE_ACCOUNTS_REPO:-himkit/claude-accounts}"
TAP_REPO="${CLAUDE_ACCOUNTS_TAP_REPO:-himkit/homebrew-tap}"
CASK="Casks/claude-accounts.rb"
VERSION="${TAG#v}"

WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

SHA="$(gh release download "$TAG" --repo "$REPO" -p "Claude-Accounts-$TAG.zip.sha256" -O - | awk '{print $1}')"
[ -n "$SHA" ] || { echo "No Claude-Accounts-$TAG.zip.sha256 asset on $REPO" >&2; exit 1; }

git clone -q "https://github.com/$TAP_REPO" "$WORK/tap"
RUBY="$WORK/tap/$CASK"
[ -f "$RUBY" ] || { echo "No $CASK in $TAP_REPO" >&2; exit 1; }
sed -i.bak -E "s/^  version \".*\"$/  version \"$VERSION\"/; s/^  sha256 \".*\"$/  sha256 \"$SHA\"/" "$RUBY"
rm -f "$RUBY.bak"
grep -q "^  version \"$VERSION\"$" "$RUBY" && grep -q "^  sha256 \"$SHA\"$" "$RUBY" \
  || { echo "Cask not updated as expected:" >&2; cat "$RUBY" >&2; exit 1; }

if [ -n "$DRY" ]; then git -C "$WORK/tap" --no-pager diff; exit 0; fi
git -C "$WORK/tap" add "$CASK"
git -C "$WORK/tap" commit -q -m "claude-accounts $VERSION"
git -C "$WORK/tap" push -q origin HEAD:main
echo "Updated $TAP_REPO/$CASK to $VERSION ($SHA)"
