#!/bin/sh

set -e
cat > /usr/share/nginx/html/env.js <<EOF
window.__ENV__ = { API_URL: "${API_URL:-http://localhost:3000}" };
EOF