#!/usr/bin/env python3
"""
Backfill clean, human-readable slugs for all listings in Omnix Storefront.
Uses the derived formula: <country> <face_value_inscription | face_value> <year> <additional_text>
"""

import json
import sqlite3
import re
import unicodedata

DB_PATH = '/home/robert/IdeaProjects/omnix-storefront/data/omnix-storefront.db'

def slugify(text: str) -> str:
    if not text:
        return ''
    text = unicodedata.normalize('NFD', text)
    text = re.sub(r'[\u0300-\u036f]', '', text)
    text = text.lower()
    text = text.replace('£', '-pound-')
    text = re.sub(r'[$€]', ' ', text)
    text = re.sub(r'[^a-z0-9]+', '-', text)
    text = re.sub(r'-+', '-', text)
    return text.strip('-')

def derive_slug(item: dict, listing_id: str) -> str:
    parts = [
        item.get('countryName') or item.get('countryCode'),
        item.get('faceValueInscription') or item.get('faceValue'),
        str(item.get('issueYear')) if item.get('issueYear') else None,
        item.get('additionalText')
    ]
    parts = [p for p in parts if p]
    if parts:
        raw = " ".join(parts)
    else:
        raw = item.get('title') or listing_id
    
    slug = slugify(raw)
    return slug if slug else listing_id

def main():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    cursor.execute("SELECT id, item_json, slug FROM listings")
    rows = cursor.fetchall()
    print(f"Total listings to update slugs for: {len(rows)}")
    
    used_slugs = set()
    updated_count = 0
    
    for listing_id, item_json_str, old_slug in rows:
        item = json.loads(item_json_str)
        base_slug = derive_slug(item, listing_id)
        
        unique_slug = base_slug
        # If collision with another listing, append short suffix from listing_id
        if unique_slug in used_slugs:
            unique_slug = f"{base_slug}-{listing_id[-6:].lower()}"
            
        used_slugs.add(unique_slug)
        
        if unique_slug != old_slug:
            cursor.execute("UPDATE listings SET slug = ? WHERE id = ?", (unique_slug, listing_id))
            updated_count += 1
            
    conn.commit()
    conn.close()
    print(f"Successfully updated {updated_count} slugs in {DB_PATH}")

if __name__ == '__main__':
    main()
