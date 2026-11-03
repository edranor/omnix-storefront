#!/usr/bin/env python3
"""
Backfill face_value, face_value_inscription, and additional_text for Omnix Storefront listings.
Judges the validity of additional_text to ensure redundant header echoes are eliminated.
"""

import json
import sqlite3
import re
import sys
import os

# Connect to Omnix tools for CoinSanitizer
OMNIX_TOOLS_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../omnix/tools'))
if OMNIX_TOOLS_PATH not in sys.path:
    sys.path.insert(0, OMNIX_TOOLS_PATH)

try:
    from coin_sanitizer import CoinSanitizer
except ImportError:
    CoinSanitizer = None

DB_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), '../data/omnix-storefront.db'))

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

DEMONYMS_COUNTRIES = {
    'greece', 'greek', 'germany', 'german', 'poland', 'polish', 'egypt', 'egyptian',
    'india', 'indian', 'ireland', 'irish', 'finland', 'finnish', 'turkey', 'turkish',
    'croatia', 'croatian', 'slovenia', 'slovenian', 'jersey', 'gibraltar', 'france', 'french',
    'china', 'chinese', 'morocco', 'moroccan', 'moroccco', 'netherlands', 'netherands', 'netherland', 'dutch',
    'dominican', 'republic', 'dominicana', 'dominica', 'emirates', 'emmirates', 'united', 'arab',
    'papua', 'guinea', 'austria', 'austrian', 'belgium', 'belgian', 'spain', 'spanish', 'italy', 'italian',
    'russia', 'russian', 'canada', 'canadian', 'australia', 'australian', 'great', 'britain', 'british',
    'kingdom', 'uk', 'usa', 'america', 'american', 'portugal', 'portuguese', 'sweden', 'swedish',
    'norway', 'norwegian', 'denmark', 'danish', 'mexico', 'mexican', 'cyprus', 'cypriot', 'peoples',
    'south', 'africa', 'african', 'czech', 'slovak', 'hungary', 'hungarian', 'argentina', 'argentine'
}

NUM_WORDS = {
    'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'twelth', 'twelfth', 'thirteen', 'fourteen', 'fifteen',
    'twenty', 'twentyfive', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
    'hundred', 'thousand', 'million', 'half', 'quarter', 'tenth', 'third', 'fourth', 'fifth'
}

CURRENCIES = {
    'drachmai', 'dracmai', 'drachma', 'dracma', 'drachme', 'kune', 'kuna', 'groszy', 'grozsy', 'grozcy',
    'pfennig', 'pfennigs', 'renten', 'markaa', 'markka', 'markkaa', 'mark', 'marks', 'lira', 'liras',
    'qirsh', 'miliemes', 'millièmes', 'anna', 'annas', 'tolarjv', 'tolar', 'pence', 'penny', 'pennies',
    'halfpenny', 'halfpennies', 'hlfpenny', 'pound', 'pounds', 'yuan', 'jaio', 'jiao', 'rupee', 'rupees',
    'reis', 'cent', 'cents', 'centimes', 'centime', 'franc', 'francs', 'dinar', 'dinars', 'dirham',
    'dirhams', 'fils', 'kurus', 'para', 'rouble', 'ruble', 'roubles', 'rubles', 'toea', 'baht',
    'shilling', 'shillings', 'florin', 'florins', 'crown', 'crowns', 'sovereign', 'sovereigns',
    'farthing', 'farthings', 'peseta', 'pesetas', 'peso', 'pesos', 'haleru', 'sol', 'escudo', 'cash'
}

NOISE_WORDS = {
    'coin', 'coins', 'year', 'two', 'date', 'to', 'new', 'old', 'type', 'piece', 'x', 'approx',
    'circ', 'ciec', 'corc', 'irc', 'fne', 'fine', 'nic', 'nce', 'nice', 'parayear', '191', '202', '201', '200p',
    'eliz', 'elizabeth', 'george', 'victoria', 'edward', 'proof', 'unc', 'ef', 'vf', 'f', 'nvf', 'gef'
}

KNOWN_VALID = [
    'ST. PAUL', 'WW1', 'BRASS', 'SCOTTISH', 'BULK LOT', 'BUN', 'VICHY',
    'HERMAN', 'VARIETY', 'SCARCE', 'HOLED', 'BEES', 'CHRISTMAS', 'BRUNEL',
    'PADDINGTON', 'FESTIVAL', 'JUBILEE', 'OVERDATE', 'ERROR', 'SPECIMEN',
    'CORONATION', 'COMMEMORATIVE', 'TERCENTENARY', 'MILLENNIUM',
    'ARMISTICE', 'ANNIVERSARY', 'SHIELD', 'BRITANNIA', 'TRAFALGAR',
    'GOLDEN HIND', 'DRAKE', 'D-DAY', 'BURNS', 'MAYFLOWER', 'ACT OF UNION',
    'DARWIN', 'DNA', 'WIRELESS', 'GUNPOWDER', 'SAMUEL JOHNSON', 'FLORENCE'
]

def clean_additional_text(raw_title: str, country: str, fv: str, year: any) -> str:
    """
    Extracts genuine commemorative/thematic text from raw messy titles.
    Judges validity: if text is merely a version or variant spelling of
    the coin's header text (<country> <face_value> <year>), returns empty string.
    """
    if not raw_title:
        return ""
    
    t = raw_title.strip()
    upper = t.upper()
    
    # 1. Strip obvious junk titles
    if re.match(r'^(?:ELIZ|eliz)(?:\s+(?:COIN|£|POUND|POUND\s+COIN|SHILLNGS))?$', t, re.IGNORECASE):
        return ""
    if re.match(r'^(?:POUND|POUND\s+COIN)$', t, re.IGNORECASE):
        return ""
    if re.match(r'^(?:ELIZ|eliz)\s+\d+$', t, re.IGNORECASE):
        return ""

    # 2. Known valid commemoratives & varieties
    for kv in KNOWN_VALID:
        if kv in upper:
            if kv == 'ST. PAUL': return "St. Paul's Cathedral"
            if kv == 'WW1': return "WW1 Outbreak"
            if kv == 'BRASS': return "Brass 12-Sided"
            if kv == 'SCOTTISH': return "Scottish Shilling"
            if kv == 'BUN': return "Bun Head"
            if kv == 'BEES': return "King Charles III Bees"
            if kv == 'BRUNEL' or kv == 'PADDINGTON': return "Brunel Paddington Station"
            if 'HALFPENCES X APPROX 200' in upper: return "Bulk Lot (~200 Halfpennies)"
            if 'TEN PENCES X 10' in upper: return "Bulk Lot (10 x 10p)"
            return t

    # 3. Residual word analysis: strip demonyms, currencies, number words, years, and noise
    words = re.findall(r'[a-zA-Z0-9]+', t.lower())
    if not words:
        return ""

    residual = []
    for w in words:
        if re.match(r'^\d{4}$', w): continue
        if re.match(r'^\d+$', w): continue
        if w in DEMONYMS_COUNTRIES: continue
        if w in NUM_WORDS: continue
        if w in CURRENCIES: continue
        if w in NOISE_WORDS: continue
        residual.append(w)

    # If no residual words left after stripping header tokens, it is just header echo
    if not residual:
        return ""

    # Also test substring replacement of country, fv, year
    norm_t = t.lower()
    for tok in [country, fv, str(year) if year else '']:
        if tok and tok.lower() in norm_t:
            norm_t = norm_t.replace(tok.lower(), '')

    clean_res = re.sub(r'[^a-zA-Z0-9]', ' ', norm_t).strip()
    if not clean_res or len(clean_res) <= 2:
        return ""

    cleaned = re.sub(r'^(?:ELIZ|eliz|POUND)\s*[:.\-]?\s*', '', t, flags=re.IGNORECASE).strip()
    return cleaned

def main():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    cursor.execute("SELECT id, item_json FROM listings")
    rows = cursor.fetchall()
    print(f"Total listings to inspect: {len(rows)}")
    
    updated_count = 0
    fv_recovered_count = 0
    
    for listing_id, item_json_str in rows:
        item = json.loads(item_json_str)
        country = item.get('countryName') or item.get('countryCode')
        fv = item.get('faceValue')
        year = item.get('issueYear')
        raw_title = item.get('title', '')
        
        changed = False

        # Recover missing face value using CoinSanitizer if missing or Unknown
        if (not fv or fv == 'Unknown') and CoinSanitizer:
            _, inferred_fv, _, _ = CoinSanitizer.sanitize_denomination('', title=raw_title, country=country)
            if inferred_fv:
                item['faceValue'] = inferred_fv
                fv = inferred_fv
                fv_recovered_count += 1
                changed = True
        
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
    print(f"Recovered face values for {fv_recovered_count} listings.")
    print(f"Successfully processed {updated_count} listings in {DB_PATH}")

if __name__ == '__main__':
    main()
