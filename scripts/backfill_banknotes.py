#!/usr/bin/env python3
import sqlite3
import json
import os

DB_PATH = os.path.join(os.path.dirname(__file__), '..', 'data', 'omnix-storefront.db')

def backfill_banknotes():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()

    paper_slugs = ['colombia-200-peso-1988', 'china-2-yuan-1990']
    updated = 0

    for slug in paper_slugs:
        c.execute('SELECT id, item_json FROM listings WHERE slug = ?', (slug,))
        row = c.fetchone()
        if row:
            id_, item_json = row
            d = json.loads(item_json)
            if d.get('categoryCode') != 'BANKNOTES':
                d['categoryCode'] = 'BANKNOTES'
                c.execute('UPDATE listings SET item_json = ? WHERE id = ?', (json.dumps(d), id_))
                updated += 1
                print(f'Updated {slug} -> BANKNOTES')

    conn.commit()
    conn.close()
    print(f'Successfully reclassified {updated} items as BANKNOTES.')

if __name__ == '__main__':
    backfill_banknotes()
