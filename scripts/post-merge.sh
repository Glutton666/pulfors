#!/bin/bash
set -e

NPM_REGISTRY="https://registry.npmjs.org"

node scripts/normalize-npm-registry.cjs --registry "$NPM_REGISTRY" --write
npm ci --registry "$NPM_REGISTRY"
