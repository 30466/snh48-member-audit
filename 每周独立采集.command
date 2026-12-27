#!/bin/bash
set -uo pipefail
umask 077
cd "$(dirname "$0")" || exit 1
result=0
/bin/bash 采集官网.command || result=1
/bin/bash 采集合作者原库.command || result=1
exit "$result"
