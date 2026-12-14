#!/usr/bin/env bash
set -euo pipefail

# The helper runs as root from an apt hook: folders it creates are writable by
# their owner only, whatever umask it was started with.
umask 022

# It also runs perl, python3 or node as root: none of them may load code named
# by the caller's environment (python3 also runs isolated, with -I).
unset PERL5OPT PERL5LIB PERLLIB PERL5DB NODE_OPTIONS NODE_PATH PYTHONSTARTUP PYTHONPATH PYTHONHOME PYTHONINSPECT

SCRIPT_TAG='<script defer="defer" src="moonstone-xbox-nav.js"></script>'

usage() {
    cat <<'EOF'
Usage: ensure-moonstone-jellyfin-web.sh [--remove | -h | --help]

Idempotently installs/syncs moonstone-xbox-nav.js into Jellyfin Web and injects
its <script defer="defer" src="moonstone-xbox-nav.js"></script> tag immediately
before the final </body> in index.html.

Options:
  (none)       Install or repair moonstone-xbox-nav.js and index.html
  --remove     Back up index.html (if modified), strip the script tag, and
               remove moonstone-xbox-nav.js from the Jellyfin Web directory
  -h, --help   Show this help message and exit

Environment overrides:
  JELLYFIN_WEB_DIR     Target web directory (default: /usr/share/jellyfin/web)
  JELLYFIN_BACKUP_DIR  Backup directory (default: /var/backups/jellyfin)
  MOONSTONE_XBOX_JS    Explicit path to the moonstone-xbox-nav.js source file
                       (default: /usr/local/share/moonstone/moonstone-xbox-nav.js,
                       then moonstone-xbox-nav.js next to this helper)

Every file and folder the helper reads from or writes to must belong to root
or to the user running it, and must not be writable by anyone else; so must
every folder on the way to them, following each symbolic link as the system
does, and every link on the way must belong to root or that user. The source,
index.html and an installed moonstone-xbox-nav.js must be regular files, not
symbolic links, and the web and backup folders must not be symbolic links
either. Otherwise the helper exits with status 1 and changes nothing.
(--remove deletes moonstone-xbox-nav.js whatever it is; a link is removed,
never followed.)
EOF
}

MODE="install"
if [ $# -eq 1 ]; then
    case "$1" in
        --remove)
            MODE="remove"
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            printf 'Error: unknown option: %s\n\n' "$1" >&2
            usage >&2
            exit 2
            ;;
    esac
elif [ $# -gt 1 ]; then
    printf 'Error: unexpected arguments: %s\n\n' "$*" >&2
    usage >&2
    exit 2
fi

# Drops trailing slashes: "[ -L link/ ]" follows the link and would let it through.
strip_slashes() {
    local name="$1"
    while [ "${#name}" -gt 1 ] && [ "${name%/}" != "$name" ]; do
        name="${name%/}"
    done
    printf '%s\n' "$name"
}

# Relative names are taken against the folder the helper was started in. It
# then works from /, so nothing it runs picks up files from that folder.
START_DIR="$PWD"
absolute() {
    case "$1" in
        /*) printf '%s\n' "$1" ;;
        *) printf '%s/%s\n' "$START_DIR" "$1" ;;
    esac
}

WEB_DIR="$(absolute "$(strip_slashes "${JELLYFIN_WEB_DIR:-/usr/share/jellyfin/web}")")"
BACKUP_DIR="$(absolute "$(strip_slashes "${JELLYFIN_BACKUP_DIR:-/var/backups/jellyfin}")")"
SCRIPT_DIR="$(CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

DEFAULT_SRC_JS="/usr/local/share/moonstone/moonstone-xbox-nav.js"
if [ -n "${MOONSTONE_XBOX_JS:-}" ]; then
    SRC_JS="$(absolute "$MOONSTONE_XBOX_JS")"
elif [ -e "$DEFAULT_SRC_JS" ] || [ -L "$DEFAULT_SRC_JS" ]; then
    SRC_JS="$DEFAULT_SRC_JS"
else
    SRC_JS="$SCRIPT_DIR/moonstone-xbox-nav.js"
fi
RUN_UID="$(id -u)"
cd /

refuse() {
    printf 'Refusing to continue: %s\n' "$1" >&2
    exit 1
}

# GNU stat takes -c; BSD and macOS stat take -f (GNU's -f means something else).
if stat -c '%u' -- / >/dev/null 2>&1; then
    STAT_STYLE="gnu"
else
    STAT_STYLE="bsd"
fi

# Prints "<owner uid> <octal mode>" for a path, without following a final link.
owner_and_mode() {
    if [ "$STAT_STYLE" = "gnu" ]; then
        stat -c '%u %a' -- "$1" 2>/dev/null
    else
        stat -f '%u %Mp%Lp' -- "$1" 2>/dev/null
    fi
}

# The helper runs as root from an apt hook, so it only trusts paths that nobody
# else can change: owned by root or by the user running it, and not writable by
# group or others. Above the last folder, a root-owned sticky folder such as /tmp
# is allowed, because nobody else can rename what is inside it.
check_owner_mode() {
    local path="$1" kind="$2" owner="" mode="" info=""
    info="$(owner_and_mode "$path")" || info=""
    read -r owner mode <<<"$info" || true
    case "$owner" in
        ''|*[!0-9]*) refuse "cannot read the owner and mode of $path" ;;
    esac
    case "$mode" in
        ''|*[!0-7]*) refuse "cannot read the owner and mode of $path" ;;
    esac
    mode=$((8#$mode))
    if [ "$owner" -ne 0 ] && [ "$owner" -ne "$RUN_UID" ]; then
        refuse "$path belongs to uid $owner, not to root or uid $RUN_UID"
    fi
    if [ $((mode & 8#022)) -ne 0 ]; then
        if [ "$kind" = "ancestor" ] && [ "$owner" -eq 0 ] && [ $((mode & 8#1000)) -ne 0 ]; then
            return 0
        fi
        refuse "$path can be written by group or others"
    fi
}

# A path that goes through a symbolic link names folders it doesn't end up in,
# and whoever can change one of those, or a link, chooses where it leads. So
# this follows the path one name at a time, as the system does, link by link
# (a link's target may hold more links): every folder it passes through must
# pass the same check as the folders it ends up in, and every link it follows
# must belong to root or to the user running the helper. It prints the
# physical folder it reaches.
check_path_walk() {
    local rest="$1" cur="" part next target info owner links=0
    case "$rest" in
        /*) ;;
        *) refuse "$1 is not an absolute path" ;;
    esac
    check_owner_mode / ancestor
    while :; do
        while [ "${rest#/}" != "$rest" ]; do
            rest="${rest#/}"
        done
        if [ -z "$rest" ]; then
            break
        fi
        part="${rest%%/*}"
        if [ "$part" = "$rest" ]; then
            rest=""
        else
            rest="${rest#*/}"
        fi
        case "$part" in
            .) continue ;;
            ..) cur="${cur%/*}"; continue ;;
        esac
        next="$cur/$part"
        if [ -L "$next" ]; then
            links=$((links + 1))
            if [ "$links" -gt 40 ]; then
                refuse "$1 goes through too many symbolic links"
            fi
            info="$(owner_and_mode "$next")" || info=""
            owner="${info%% *}"
            case "$owner" in
                ''|*[!0-9]*) refuse "cannot read the owner of $next" ;;
            esac
            if [ "$owner" -ne 0 ] && [ "$owner" -ne "$RUN_UID" ]; then
                refuse "$next is a symbolic link that belongs to uid $owner, not to root or uid $RUN_UID"
            fi
            target="$(readlink -- "$next")" || refuse "cannot read the symbolic link $next"
            if [ -z "$target" ]; then
                refuse "cannot read the symbolic link $next"
            fi
            case "$target" in
                /*) cur="" ;;
            esac
            rest="$target${rest:+/$rest}"
            continue
        fi
        if [ ! -d "$next" ]; then
            refuse "$next is not a folder"
        fi
        check_owner_mode "$next" ancestor
        cur="$next"
    done
    printf '%s\n' "${cur:-/}"
}

# Checks a folder, every folder and link on the way to it, and every folder
# above its physical path, and prints that physical path. Everything after
# this uses the physical path, so a link on the way can't be swapped later.
# Trailing slashes are dropped first: "[ -L link/ ]" follows the link and
# would let it through.
trusted_dir() {
    local dir physical walked walk
    dir="$(strip_slashes "$1")"
    if [ -z "$dir" ]; then
        refuse "an empty folder name"
    fi
    if [ -L "$dir" ]; then
        refuse "$dir is a symbolic link"
    fi
    walked="$(check_path_walk "$dir")" || exit 1
    physical="$(CDPATH='' cd -P -- "$dir" 2>/dev/null && pwd -P)" || refuse "cannot open $dir"
    if [ "$walked" != "$physical" ]; then
        refuse "$dir changed while it was being checked"
    fi
    check_owner_mode "$physical" folder
    walk="$physical"
    while [ "$walk" != "/" ]; do
        walk="$(dirname -- "$walk")"
        check_owner_mode "$walk" ancestor
    done
    printf '%s\n' "$physical"
}

# Checks a regular file and the folders above it, and prints its physical path.
trusted_file() {
    local file="$1" dir base
    if [ -L "$file" ]; then
        refuse "$file is a symbolic link"
    fi
    if [ ! -f "$file" ]; then
        refuse "$file is not a regular file"
    fi
    base="$(basename -- "$file")"
    dir="$(trusted_dir "$(dirname -- "$file")")" || exit 1
    if [ -L "$dir/$base" ] || [ ! -f "$dir/$base" ]; then
        refuse "$dir/$base changed while it was being checked"
    fi
    check_owner_mode "$dir/$base" file
    printf '%s\n' "$dir/$base"
}

# A file the helper reads or replaces inside a folder that's already trusted:
# if it's there, it must be a regular file nobody else can change.
check_existing_file() {
    local file="$1"
    if [ -L "$file" ]; then
        refuse "$file is a symbolic link"
    fi
    if [ -e "$file" ]; then
        if [ ! -f "$file" ]; then
            refuse "$file is not a regular file"
        fi
        check_owner_mode "$file" file
    fi
}

TMP_JS=""
TMP_HTML=""

cleanup() {
    if [ -n "${TMP_JS:-}" ] && [ -e "$TMP_JS" ]; then
        rm -f "$TMP_JS"
    fi
    if [ -n "${TMP_HTML:-}" ] && [ -e "$TMP_HTML" ]; then
        rm -f "$TMP_HTML"
    fi
}
trap cleanup EXIT

# Creates the backup folder if it's missing and checks it. This runs before
# anything else is written, so a refusal here leaves everything as it was.
prepare_backup_dir() {
    # Only a missing folder is created: install -d would also reset the mode
    # and owner of one that's already there.
    if [ ! -e "$BACKUP_DIR" ] && [ ! -L "$BACKUP_DIR" ]; then
        if [ "$RUN_UID" -eq 0 ]; then
            install -d -m 0755 -o root -g root -- "$BACKUP_DIR"
        else
            mkdir -p -m 0755 -- "$BACKUP_DIR"
        fi
    fi
    BACKUP_DIR="$(trusted_dir "$BACKUP_DIR")" || exit 1
}

# Backups are kept: one per change to index.html, which on a package install
# means one per jellyfin-web upgrade. They're small and safe to delete.
backup_index_html() {
    local prefix="$1"
    local ts target suffix
    ts="$(date +%Y%m%d%H%M%S)"
    target="$BACKUP_DIR/${prefix}-${ts}"
    if [ -e "$target" ]; then
        suffix=1
        while [ -e "${target}.${suffix}" ]; do
            suffix=$((suffix + 1))
        done
        target="${target}.${suffix}"
    fi
    cp -p "$WEB_DIR/index.html" "$target"
}

inject_script_tag() {
    local in_file="$1"
    local out_file="$2"

    if command -v perl >/dev/null 2>&1; then
        perl -e '
            use strict;
            use warnings;
            my ($in, $out, $tag) = @ARGV;
            open my $fh, "<:raw", $in or die "open $in: $!\n";
            local $/;
            my $data = <$fh>;
            close $fh;
            my $pos = rindex(lc($data), "</body>");
            exit 10 if $pos < 0;
            substr($data, $pos, 0, $tag);
            open my $oh, ">:raw", $out or die "open $out: $!\n";
            print {$oh} $data or die "write $out: $!\n";
            close $oh or die "close $out: $!\n";
        ' -- "$in_file" "$out_file" "$SCRIPT_TAG"
    elif command -v python3 >/dev/null 2>&1; then
        python3 -I - "$in_file" "$out_file" "$SCRIPT_TAG" <<'PYEOF'
import pathlib, sys

src = pathlib.Path(sys.argv[1]).read_bytes()
tag = sys.argv[3].encode("utf-8")
idx = src.lower().rfind(b"</body>")
if idx < 0:
    sys.exit(10)
pathlib.Path(sys.argv[2]).write_bytes(src[:idx] + tag + src[idx:])
PYEOF
    elif command -v node >/dev/null 2>&1; then
        node - "$in_file" "$out_file" "$SCRIPT_TAG" <<'NODEEOF'
const fs = require('node:fs');
const [inFile, outFile, tag] = process.argv.slice(2);
const src = fs.readFileSync(inFile);
const lower = Buffer.from(src);
for (let i = 0; i < lower.length; i++) {
  if (lower[i] >= 65 && lower[i] <= 90) {
    lower[i] += 32;
  }
}
const idx = lower.lastIndexOf(Buffer.from('</body>'));
if (idx < 0) process.exit(10);
const out = Buffer.concat([src.subarray(0, idx), Buffer.from(tag, 'utf8'), src.subarray(idx)]);
fs.writeFileSync(outFile, out);
NODEEOF
    else
        printf 'Error: perl, python3, or node is required to edit index.html\n' >&2
        return 1
    fi
}

strip_script_tag() {
    local in_file="$1"
    local out_file="$2"

    if command -v perl >/dev/null 2>&1; then
        perl -e '
            use strict;
            use warnings;
            my ($in, $out) = @ARGV;
            open my $fh, "<:raw", $in or die "open $in: $!\n";
            local $/;
            my $data = <$fh>;
            close $fh;
            $data =~ s/<script[^>]*src=["\x27]moonstone-xbox-nav\.js["\x27][^>]*><\/script>//gi;
            open my $oh, ">:raw", $out or die "open $out: $!\n";
            print {$oh} $data or die "write $out: $!\n";
            close $oh or die "close $out: $!\n";
        ' -- "$in_file" "$out_file"
    elif command -v python3 >/dev/null 2>&1; then
        python3 -I - "$in_file" "$out_file" <<'PYEOF'
import pathlib, re, sys

src = pathlib.Path(sys.argv[1]).read_bytes()
out = re.sub(
    rb"""<script[^>]*src=["']moonstone-xbox-nav\.js["'][^>]*></script>""",
    b"",
    src,
    flags=re.IGNORECASE,
)
pathlib.Path(sys.argv[2]).write_bytes(out)
PYEOF
    elif command -v node >/dev/null 2>&1; then
        node - "$in_file" "$out_file" <<'NODEEOF'
const fs = require('node:fs');
const [inFile, outFile] = process.argv.slice(2);
const src = fs.readFileSync(inFile);
const outStr = src
  .toString('latin1')
  .replace(/<script[^>]*src=["']moonstone-xbox-nav\.js["'][^>]*><\/script>/gi, '');
fs.writeFileSync(outFile, Buffer.from(outStr, 'latin1'));
NODEEOF
    else
        printf 'Error: perl, python3, or node is required to edit index.html\n' >&2
        return 1
    fi
}

# No Jellyfin Web here (the hook runs after every dpkg call): nothing to do.
# Anything else at that path, such as a dangling link, is checked and refused.
if [ ! -e "$WEB_DIR" ] && [ ! -L "$WEB_DIR" ]; then
    exit 0
fi
WEB_DIR="$(trusted_dir "$WEB_DIR")" || exit 1
check_existing_file "$WEB_DIR/index.html"
# Check the backup folder, or the folder it will be created in, before
# anything is written.
BACKUP_CHECK="$BACKUP_DIR"
while [ ! -e "$BACKUP_CHECK" ] && [ ! -L "$BACKUP_CHECK" ]; do
    BACKUP_CHECK="$(dirname -- "$BACKUP_CHECK")"
done
trusted_dir "$BACKUP_CHECK" >/dev/null || exit 1

if [ "$MODE" = "remove" ]; then
    if [ -f "$WEB_DIR/index.html" ] && grep -qF 'moonstone-xbox-nav.js' "$WEB_DIR/index.html"; then
        prepare_backup_dir
        backup_index_html "index.html.pre-moonstone-remove"
        TMP_HTML="$(mktemp "$WEB_DIR/.index.html.tmp.XXXXXX")"
        strip_script_tag "$WEB_DIR/index.html" "$TMP_HTML"
        chmod 0644 "$TMP_HTML"
        if [ "$RUN_UID" -eq 0 ]; then
            chown root:root "$TMP_HTML"
        fi
        mv -f "$TMP_HTML" "$WEB_DIR/index.html"
        TMP_HTML=""
    fi
    rm -f "$WEB_DIR/moonstone-xbox-nav.js"
    exit 0
fi

if [ ! -f "$WEB_DIR/index.html" ]; then
    exit 0
fi
if [ ! -e "$SRC_JS" ] && [ ! -L "$SRC_JS" ]; then
    exit 0
fi
SRC_JS="$(trusted_file "$SRC_JS")" || exit 1
check_existing_file "$WEB_DIR/moonstone-xbox-nav.js"
ADD_TAG=0
if ! grep -qF 'moonstone-xbox-nav.js' "$WEB_DIR/index.html" && grep -qi '</body>' "$WEB_DIR/index.html"; then
    ADD_TAG=1
    prepare_backup_dir
fi

if [ ! -f "$WEB_DIR/moonstone-xbox-nav.js" ] || ! cmp -s "$SRC_JS" "$WEB_DIR/moonstone-xbox-nav.js"; then
    TMP_JS="$(mktemp "$WEB_DIR/.moonstone-xbox-nav.js.tmp.XXXXXX")"
    cp "$SRC_JS" "$TMP_JS"
    chmod 0644 "$TMP_JS"
    if [ "$RUN_UID" -eq 0 ]; then
        chown root:root "$TMP_JS"
    fi
    mv -f "$TMP_JS" "$WEB_DIR/moonstone-xbox-nav.js"
    TMP_JS=""
fi

if [ "$ADD_TAG" -eq 1 ]; then
    backup_index_html "index.html.pre-moonstone"
    TMP_HTML="$(mktemp "$WEB_DIR/.index.html.tmp.XXXXXX")"
    inject_script_tag "$WEB_DIR/index.html" "$TMP_HTML"
    chmod 0644 "$TMP_HTML"
    if [ "$RUN_UID" -eq 0 ]; then
        chown root:root "$TMP_HTML"
    fi
    mv -f "$TMP_HTML" "$WEB_DIR/index.html"
    TMP_HTML=""
fi
