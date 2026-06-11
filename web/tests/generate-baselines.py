#!/usr/bin/env python3
"""用 Python 版转换器重新生成 web 基准文件（在仓库根目录执行：uv run python web/tests/generate-baselines.py）

注意：基准文件无尾随换行，必须用 write 而非 print 写入。
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from main import TableToLuaConverter  # noqa: E402

CASES = [
    ('example_data.csv', 'example_data.lua', False),
    ('example_nested.csv', 'example_nested.lua', True),
    ('example_nested_single.csv', 'example_nested_single.lua', True),
    ('test_reward.csv', 'test_reward.lua', True),
    ('test_weapon.csv', 'test_weapon.lua', True),
]


def main():
    converter = TableToLuaConverter()
    baselines = ROOT / 'web' / 'tests' / 'baselines'
    for src, dst, nested in CASES:
        df = converter.read_table(str(ROOT / src))
        lua = converter.dataframe_to_lua_table(
            df, table_name='data', use_first_row_as_keys=True,
            index_based=False, nested_mode=nested,
        )
        (baselines / dst).write_text(lua, encoding='utf-8')
        print(f'wrote {dst}')


if __name__ == '__main__':
    main()
