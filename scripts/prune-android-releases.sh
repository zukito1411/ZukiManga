#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
: "${GITHUB_REPOSITORY:?Set the release repository.}"
: "${ZUKIMANGA_BUILD_NUMBER:?Set the current build number.}"
expired="$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100" |
    node scripts/release-policy.mjs "android-v1.0.$ZUKIMANGA_BUILD_NUMBER")"
while IFS= read -r tag; do
    [[ -n "$tag" ]] || continue
    [[ "$tag" =~ ^android-v[0-9]+\.[0-9]+\.[0-9]+$ ]]
    gh release delete "$tag" --cleanup-tag --yes
done <<< "$expired"
