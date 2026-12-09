#!/bin/sh
# Runs unklog with the Node.js runtime shipped in the package, so no system Node.js is needed.
exec /usr/lib/unklog/node /usr/lib/unklog/unklog.mjs "$@"
