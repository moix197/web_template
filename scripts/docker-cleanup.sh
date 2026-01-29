#!/bin/bash
# Clean Docker build cache and keep last N images per repository
# Usage: ./docker-cleanup.sh [KEEP_COUNT]

KEEP=${1:-2}  # Default: keep last 2

echo "=== Docker Cleanup ==="

# 1. Clear BuildKit build cache (this is where most space goes!)
echo ""
echo "Clearing build cache..."
docker builder prune -a -f 2>/dev/null || echo "Could not clear build cache (may be corrupted)"

# 2. Keep last N images per repository
echo ""
echo "Cleaning images (keeping last $KEEP per repository)..."

repos=$(docker images --format "{{.Repository}}" | grep -v "^<none>$" | sort -u)

for repo in $repos; do
    images_to_delete=$(docker images --format "{{.ID}} {{.Repository}} {{.CreatedAt}}" \
        | grep " $repo " \
        | sort -k3 -r \
        | tail -n +$((KEEP + 1)) \
        | awk '{print $1}')

    if [ -n "$images_to_delete" ]; then
        echo "Removing old images from $repo..."
        echo "$images_to_delete" | xargs -r docker rmi -f 2>/dev/null || true
    fi
done

# 3. Remove dangling images (untagged)
echo ""
echo "Removing dangling images..."
docker image prune -f

echo ""
echo "=== Cleanup complete ==="
docker system df 2>/dev/null || echo "Could not get disk usage (build cache may need Docker restart)"
