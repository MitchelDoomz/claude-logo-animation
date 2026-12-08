#!/bin/sh
# Linux / any terminal: ./start.sh
cd "$(dirname "$0")" && exec python3 server.py "$@"
