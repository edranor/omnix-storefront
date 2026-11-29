#!/usr/bin/env bash
# Copyright (C) 2026 Robert Scott
# SPDX-License-Identifier: AGPL-3.0-or-later
set -euo pipefail

CONTAINER="omnix-storefront"
CLEAR_STOREFRONT=0
CLEAR_PULSE=0
DO_RESTART=1
DRY_RUN=0
ASSUME_YES=0
SSH_TARGET=""

usage() {
	cat <<'EOF'
Usage: clear-api-keys.sh [options] <ssh-target>

SSH into a remote host, clear DB-stored API keys inside the omnix-storefront
Docker container (so Storefront falls back to .env bootstrap keys), and
optionally restart the container to clear any 429 rate-limit lockouts.

Required key flags (specify at least one):
  --storefront         Clear Storefront admin API key (storefront_api_key_*)
  --pulse              Clear Omnix Pulse API key (pulse_api_key_encrypted)
  --all                Clear both Storefront and Pulse API keys

Options:
  --container <name>   Docker container name (default: omnix-storefront)
  --no-restart         Skip restarting the container after clearing keys
  --dry-run            Print planned actions without connecting over SSH
  -y, --yes            Skip interactive confirmation prompt
  -h, --help           Show this help message

Examples:
  ./scripts/clear-api-keys.sh --storefront deploy@shop.example.com
  ./scripts/clear-api-keys.sh --all --yes omnix-prod
  ./scripts/clear-api-keys.sh --pulse --no-restart root@192.0.2.10
EOF
}

while [[ $# -gt 0 ]]; do
	case "$1" in
		--storefront)
			CLEAR_STOREFRONT=1
			shift
			;;
		--pulse)
			CLEAR_PULSE=1
			shift
			;;
		--all)
			CLEAR_STOREFRONT=1
			CLEAR_PULSE=1
			shift
			;;
		--container)
			if [[ $# -lt 2 || -z "$2" ]]; then
				echo "Error: --container requires a container name." >&2
				exit 2
			fi
			CONTAINER="$2"
			shift 2
			;;
		--no-restart)
			DO_RESTART=0
			shift
			;;
		--dry-run)
			DRY_RUN=1
			shift
			;;
		-y|--yes)
			ASSUME_YES=1
			shift
			;;
		-h|--help)
			usage
			exit 0
			;;
		--)
			shift
			if [[ $# -gt 0 ]]; then
				if [[ -n "$SSH_TARGET" || $# -gt 1 ]]; then
					echo "Error: expected exactly one <ssh-target>." >&2
					exit 2
				fi
				SSH_TARGET="$1"
			fi
			break
			;;
		-*)
			echo "Error: unknown option: $1" >&2
			echo >&2
			usage >&2
			exit 2
			;;
		*)
			if [[ -n "$SSH_TARGET" ]]; then
				echo "Error: unexpected extra argument: $1" >&2
				exit 2
			fi
			SSH_TARGET="$1"
			shift
			;;
	esac
done

if [[ -z "$SSH_TARGET" ]]; then
	echo "Error: <ssh-target> is required." >&2
	echo >&2
	usage >&2
	exit 2
fi

if [[ "$CLEAR_STOREFRONT" -eq 0 && "$CLEAR_PULSE" -eq 0 ]]; then
	echo "Error: specify at least one key flag (--storefront, --pulse, or --all)." >&2
	echo >&2
	usage >&2
	exit 2
fi

if [[ ! "$CONTAINER" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]; then
	echo "Error: invalid container name: $CONTAINER" >&2
	exit 2
fi

KEYS_SUMMARY=()
SQL_SETS=()
if [[ "$CLEAR_STOREFRONT" -eq 1 ]]; then
	KEYS_SUMMARY+=("storefront (storefront_api_key_*)")
	SQL_SETS+=(
		"storefront_api_key_encrypted = NULL"
		"storefront_api_key_rotated_at = NULL"
		"storefront_api_key_previous_encrypted = NULL"
		"storefront_api_key_grace_until = NULL"
	)
fi
if [[ "$CLEAR_PULSE" -eq 1 ]]; then
	KEYS_SUMMARY+=("pulse (pulse_api_key_encrypted)")
	SQL_SETS+=("pulse_api_key_encrypted = NULL")
fi

join_by() {
	local sep="$1"
	shift
	local out="$1"
	shift
	for item in "$@"; do
		out+="${sep}${item}"
	done
	printf '%s' "$out"
}

SQL_SET_CLAUSE="$(join_by ', ' "${SQL_SETS[@]}")"
SQL_PREVIEW="UPDATE storefront_config SET ${SQL_SET_CLAUSE} WHERE id = 1;"
KEYS_LABEL="$(join_by ', ' "${KEYS_SUMMARY[@]}")"

echo "SSH target : $SSH_TARGET"
echo "Container  : $CONTAINER"
echo "Clear keys : $KEYS_LABEL"
echo "Restart    : $([[ "$DO_RESTART" -eq 1 ]] && echo "yes" || echo "no")"

if [[ "$DRY_RUN" -eq 1 ]]; then
	echo
	echo "[dry-run] Would execute via SSH on $SSH_TARGET:"
	echo "  1. Verify container '$CONTAINER' is running"
	echo "  2. docker exec $CONTAINER node (...) -> $SQL_PREVIEW"
	if [[ "$DO_RESTART" -eq 1 ]]; then
		echo "  3. docker restart $CONTAINER"
	fi
	exit 0
fi

if ! command -v ssh >/dev/null 2>&1; then
	echo "Error: ssh client not found in PATH." >&2
	exit 1
fi

if [[ "$ASSUME_YES" -ne 1 ]]; then
	echo
	read -r -p "Proceed? [y/N] " reply
	case "$reply" in
		[yY]|[yY][eE][sS]) ;;
		*)
			echo "Aborted."
			exit 1
			;;
	esac
fi

echo
ssh -T "$SSH_TARGET" "bash -s -- $CONTAINER $CLEAR_STOREFRONT $CLEAR_PULSE $DO_RESTART" <<'EOF'
set -euo pipefail

container="$1"
clear_storefront="$2"
clear_pulse="$3"
do_restart="$4"

if ! command -v docker >/dev/null 2>&1; then
	echo "Error: docker not found on remote host." >&2
	exit 1
fi

running="$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null || true)"
if [[ "$running" != "true" ]]; then
	echo "Error: container '$container' is not running (state: ${running:-not found})." >&2
	exit 1
fi

echo "Clearing selected API keys in '$container'..."
docker exec -i "$container" node - "$clear_storefront" "$clear_pulse" <<'NODE'
const Database = require('better-sqlite3');
const clearStorefront = process.argv[2] === '1';
const clearPulse = process.argv[3] === '1';

const sets = [];
if (clearStorefront) {
	sets.push(
		'storefront_api_key_encrypted = NULL',
		'storefront_api_key_rotated_at = NULL',
		'storefront_api_key_previous_encrypted = NULL',
		'storefront_api_key_grace_until = NULL'
	);
}
if (clearPulse) {
	sets.push('pulse_api_key_encrypted = NULL');
}

const dbPath = process.env.DATABASE_URL || '/app/data/omnix-storefront.db';
const db = new Database(dbPath);
try {
	const sql = `UPDATE storefront_config SET ${sets.join(', ')} WHERE id = 1`;
	const info = db.prepare(sql).run();
	console.log(`Updated ${info.changes} row(s) in ${dbPath}.`);
} finally {
	db.close();
}
NODE

if [[ "$do_restart" -eq 1 ]]; then
	echo "Restarting container '$container'..."
	docker restart "$container" >/dev/null
	echo "Container '$container' restarted."
fi
EOF
