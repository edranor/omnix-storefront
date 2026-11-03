#!/usr/bin/env python3
"""
Backfill face_value_inscription and additional_text for Omnix Storefront listings.
"""

import json
import sqlite3
import re

DB_PATH = '/home/robert/IdeaProjects/omnix-storefront/data/omnix-storefront.db'

# Mapping of British face values to physical coin inscriptions
GB_INSCRIPTIONS = {
    '1 Farthing': 'ONE FARTHING',
    '½d': 'HALF PENNY',
    '1d': 'ONE PENNY',
    '3d': 'THREEPENCE',
    '4d': 'FOURPENCE',
    '6d': 'SIXPENCE',
    '1/-': 'ONE SHILLING',
    '2/-': 'TWO SHILLINGS',
    '2/6': 'HALF CROWN',
    '5/-': 'FIVE SHILLINGS',
    '10p': 'TEN PENCE',
    '20p': 'TWENTY PENCE',
    '50p': 'FIFTY PENCE',
    '2p': 'TWO PENCE',
    '5p': 'FIVE PENCE',
    '£1': 'ONE POUND',
    '£2': 'TWO POUNDS',
}

def clean_additional_text(raw_title: str, country: str, fv: str, year: any) -> str:
    """
    Extracts genuine commemorative/thematic text from raw messy titles.
    If the title is just '<Country> <FaceValue> <Year>', returns empty string so
    the card isn't cluttered with redundant text.
    """
    if not raw_title:
        return ""
    
    t = raw_title.strip()
    
    # 1. Strip junk titles
    if re.match(r'^(?:ELIZ|eliz)(?:\s+(?:COIN|£|POUND|POUND\s+COIN|SHILLNGS))?$', t, re.IGNORECASE):
        return ""
    if re.match(r'^(?:POUND|POUND\s+COIN)$', t, re.IGNORECASE):
        return ""
    if re.match(r'^(?:ELIZ|eliz)\s+\d+$', t, re.IGNORECASE):
        return ""
        
    # 2. Known commemoratives and themes
    if "PAULS" in t.upper():
        return "St. Paul's Cathedral"
    if "WW1" in t.upper():
        return "WW1 Outbreak"
    if "SCOTTISH" in t.upper():
        return "Scottish Shilling"
    if "BRASS" in t.upper():
        return "Brass 12-Sided"
    if "HALFPENCES X APPROX 200" in t.upper():
        return "Bulk Lot (~200 Halfpennies)"
    if "TEN PENCES X 10" in t.upper():
        return "Bulk Lot (10 x 10p)"
        
    # 3. Check if standard repetitive format: "<Country> <FV> <Year>"
    # e.g. "Bahrain 100 Fils 1992" where country=Bahrain, fv=100 Fils, year=1992
    norm_t = t.lower()
    norm_country = (country or "").lower()
    norm_fv = (fv or "").lower()
    norm_year = str(year) if year else ""
    
    # Remove country, fv, and year from title to see if anything unique remains
    remainder = norm_t
    if norm_country and norm_country in remainder:
        remainder = remainder.replace(norm_country, "")
    if norm_fv and norm_fv in remainder:
        remainder = remainder.replace(norm_fv, "")
    if norm_year and norm_year in remainder:
        remainder = remainder.replace(norm_year, "")
        
    remainder = re.sub(r'[^a-zA-Z0-9]', ' ', remainder).strip()
    # If nothing meaningful left (e.g. only spaces or empty), there is no extra additional text
    if not remainder or len(remainder) <= 2:
        return ""
        
    # Otherwise, return cleaned original text
    cleaned = re.sub(r'^(?:ELIZ|eliz|POUND)\s*[:.\-]?\s*', '', t, flags=re.IGNORECASE).strip()
    return cleaned

def main():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    cursor.execute("SELECT id, item_json FROM listings")
    rows = cursor.fetchall()
    print(f"Total listings to inspect: {len(rows)}")
    
    updated_count = 0
    
    for listing_id, item_json_str in rows:
        item = json.loads(item_json_str)
        country = item.get('countryName') or item.get('countryCode')
        fv = item.get('faceValue')
        year = item.get('issueYear')
        raw_title = item.get('title', '')
        
        changed = False
        
        # Populate face_value_inscription
        if country == 'Great Britain' and fv in GB_INSCRIPTIONS:
            inscription = GB_INSCRIPTIONS[fv]
            if item.get('faceValueInscription') != inscription:
                item['faceValueInscription'] = inscription
                changed = True
                
        # Compute additional_text
        additional = clean_additional_text(raw_title, country, fv, year)
        if additional:
            if item.get('additionalText') != additional:
                item['additionalText'] = additional
                changed = True
        elif 'additionalText' in item:
            del item['additionalText']
            changed = True
            
        if changed:
            new_json_str = json.dumps(item)
            cursor.execute("UPDATE listings SET item_json = ? WHERE id = ?", (new_json_str, listing_id))
            updated_count += 1
            
    conn.commit()
    conn.close()
    print(f"Successfully processed {updated_count} listings in {DB_PATH}")

if __name__ == '__main__':
    main()
