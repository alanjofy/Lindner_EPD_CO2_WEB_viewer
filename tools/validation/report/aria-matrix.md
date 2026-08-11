# ARIA Knowledge Matrix

Checks: 196 · Failures: 0

## boden

| check | expected | actual | |
|---|---|---|---|
| product count | `67` | `67` | PASS |
| families | `Hollow floor,Raised floor` | `Hollow floor,Raised floor` | PASS |
| variant | `LIGNA B 28 Wood-based panels for raised floor` | `LIGNA B 28 Wood-based panels for raised floor` | PASS |
| declared unit | `17.36` | `17.36` | PASS |
| scenario count | `2` | `2` | PASS |
| scenario 1 name | `Refurbishment for reuse` | `Refurbishment for reuse` | PASS |
| scenario 1 description | `When the product reaches its end of life in the current building, product can be carefully deconstructed and refurbished locally or central inorder to be used in a new building project. This scenario has the highest potential for circularity, significantly reducing the need for new raw materials in future productions of LIGNA.` | `When the product reaches its end of life in the current building, product can be carefully deconstructed and refurbished locally or central inorder to be used in a new building project. This scenario has the highest potential for circularity, significantly reducing the need for new raw materials in future productions of LIGNA.` | PASS |
| A1-A3 (scenario 1) | `-22.5` | `-22.5` | PASS |
| C3 scenario 1 | `0.252` | `0.252` | PASS |
| C3 scenario 2 | `26` | `26` | PASS |
| D scenario 2 | `-7.69` | `-7.69` | PASS |
| A1-C4 scenario 1 | `3.4907` | `3.4907` | PASS |
| net carbon scenario 1 | `-26.409299999999998` | `-26.409299999999998` | PASS |
| EPD row resolved by variant, not by type | `true` | `true` | PASS |
| EPD issue date | `13.06.2025` | `13.06.2025` | PASS |
| EPD valid to | `12.06.2030` | `12.06.2030` | PASS |
| EPD file | `epd-gm-b-002-ligna--en.pdf` | `epd-gm-b-002-ligna--en.pdf` | PASS |
| EPD not taken from the first type row | `true` | `true` | PASS |
| module descriptions present | `true` | `true` | PASS |
| DE scenario 1 description | `` | `` | PASS |
| variant without EPD stays empty | `` | `` | PASS |
| variant without EPD has no dates | `` | `` | PASS |
| LIGNA variants checked | `true` | `true` | PASS |
| LIGNA variants with a wrong EPD | `0` | `0` | PASS |

## wall

| check | expected | actual | |
|---|---|---|---|
| family | `Glass partition walls` | `Glass partition walls` | PASS |
| scenario 1 name | `100% landfilling` | `100% landfilling` | PASS |
| A1-A3 | `97.3` | `97.3` | PASS |
| D | `-25.8` | `-25.8` | PASS |
| A1-C4 | `108.141` | `108.141` | PASS |
| EPD file | `epd-nb-w-rr-001-glass-partition-walls--en.pdf` | `epd-nb-w-rr-001-glass-partition-walls--en.pdf` | PASS |
| LCA report | `lca-nb-b-145-Lindner-life-stereo-125.pdf` | `lca-nb-b-145-Lindner-life-stereo-125.pdf` | PASS |

## ceiling

| check | expected | actual | |
|---|---|---|---|
| family | `Bandrasterdecken` | `Bandrasterdecken` | PASS |
| scenario count | `2` | `2` | PASS |
| scenario 2 name | `Reuse` | `Reuse` | PASS |
| C1 fixed across scenarios | `0` | `0` | PASS |
| C3 scenario 2 | `0.29` | `0.29` | PASS |
| D scenario 2 | `-17.74` | `-17.74` | PASS |
| A1-C4 scenario 1 (summed) | `21.57` | `21.57` | PASS |
| LCA report | `lca-nb-b-151-Lindner-LMD-B-100-7.69.pdf` | `lca-nb-b-151-Lindner-LMD-B-100-7.69.pdf` | PASS |

## epd-publishing

| check | expected | actual | |
|---|---|---|---|
| ceiling/script.js no longer assigns 20.08.2025 | `false` | `false` | PASS |
| ceiling/script.js no longer assigns 19.08.2030 | `false` | `false` | PASS |
| clean-room/script.js no longer assigns 20.08.2025 | `false` | `false` | PASS |
| clean-room/script.js no longer assigns 19.08.2030 | `false` | `false` | PASS |
| wall/script.js no longer assigns 03.06.2025 | `false` | `false` | PASS |
| wall/script.js no longer assigns 02.06.2030 | `false` | `false` | PASS |
| wall/script.js no longer assigns 11.05.2026 | `false` | `false` | PASS |
| wall/script.js no longer assigns 10.05.2031 | `false` | `false` | PASS |
| stutzen/script.js no longer assigns 17.02.2026 | `false` | `false` | PASS |
| stutzen/script.js no longer assigns 16.02.2031 | `false` | `false` | PASS |
| ceiling epd.csv has rows | `true` | `true` | PASS |
| ceiling epd.csv has column "Produktfamilie" | `true` | `true` | PASS |
| ceiling epd.csv has column "Produkttyp" | `true` | `true` | PASS |
| ceiling epd.csv has column "Gewicht" | `true` | `true` | PASS |
| ceiling epd.csv has column "epd" | `true` | `true` | PASS |
| ceiling epd.csv has column "Issue date" | `true` | `true` | PASS |
| ceiling epd.csv has column "Valid to" | `true` | `true` | PASS |
| clean-room epd.csv has rows | `true` | `true` | PASS |
| clean-room epd.csv has column "Produktfamilie" | `true` | `true` | PASS |
| clean-room epd.csv has column "Produkttyp" | `true` | `true` | PASS |
| clean-room epd.csv has column "Gewicht" | `true` | `true` | PASS |
| clean-room epd.csv has column "epd" | `true` | `true` | PASS |
| clean-room epd.csv has column "Issue date" | `true` | `true` | PASS |
| clean-room epd.csv has column "Valid to" | `true` | `true` | PASS |
| wall epd.csv has rows | `true` | `true` | PASS |
| wall epd.csv has column "product" | `true` | `true` | PASS |
| wall epd.csv has column "epd" | `true` | `true` | PASS |
| wall epd.csv has column "Issue date" | `true` | `true` | PASS |
| wall epd.csv has column "Valid to" | `true` | `true` | PASS |
| ceiling EPD document from epd.csv | `lca-nb-b-151-Lindner-LMD-B-100-7.69.pdf` | `lca-nb-b-151-Lindner-LMD-B-100-7.69.pdf` | PASS |
| ceiling EPD issue date from epd.csv | `` | `` | PASS |
| ceiling EPD valid-to from epd.csv | `` | `` | PASS |
| wall EPD issue date from epd.csv | `` | `` | PASS |
| wall EPD valid-to from epd.csv | `` | `` | PASS |
| stutzen EPD file absent | `` | `` | PASS |
| stutzen EPD issue date absent | `` | `` | PASS |
| stutzen epd.csv not published | `false` | `false` | PASS |

## clean-room

| check | expected | actual | |
|---|---|---|---|
| family | `Clean_room_post_cap_ceilings` | `Clean_room_post_cap_ceilings` | PASS |
| scenario 1 name | `Recycling` | `Recycling` | PASS |
| scenario 2 name | `Reuse` | `Reuse` | PASS |
| A1-A3 scenario 1 | `92.28` | `92.28` | PASS |
| A1-A3 scenario 2 (A1-A3.1 column) | `92.28` | `92.28` | PASS |
| A4 scenario 2 (A4.1 column) | `0.31` | `0.31` | PASS |
| A5 scenario 2 (A5.1 column) | `2.98` | `2.98` | PASS |
| C1 scenario 2 (C1.1 column) | `0` | `0` | PASS |
| D scenario 2 | `-80.01` | `-80.01` | PASS |
| A1-C4 scenario 2 includes production + construction | `97.34000000000002` | `97.34000000000002` | PASS |
| scenario 2 total is not scenario 2 end-of-life only | `true` | `true` | PASS |

## stutzen

| check | expected | actual | |
|---|---|---|---|
| scenario name from ALL row | `95% Recycling · 5% landfilling` | `95% Recycling · 5% landfilling` | PASS |
| A1-A3 matches PedestalEngine | `2.268653435043529` | `2.268653435043529` | PASS |
| D matches PedestalEngine | `-1.408198454519085` | `-1.408198454519085` | PASS |
| A1-C4 matches PedestalEngine | `2.520115284083159` | `2.520115284083159` | PASS |
| LCA report | `lca-nb-b-102-Pedestal_M1_15mm.pdf` | `lca-nb-b-102-Pedestal_M1_15mm.pdf` | PASS |

## other

| check | expected | actual | |
|---|---|---|---|
| A1-A3 | `12` | `12` | PASS |
| EPD declaration number | `EPD-LIN-20250292-IBA1-EN` | `EPD-LIN-20250292-IBA1-EN` | PASS |
| TODO LCA report treated as missing | `` | `` | PASS |
| impacts.csv still has duplicated D headers | `true` | `true` | PASS |
| Module D scenario 1 = first D column | `-3.8` | `-3.8` | PASS |
| Module D scenario 2 = first D/1 column | `-13` | `-13` | PASS |
| Module D is not null | `true` | `true` | PASS |
| trailing TODO block not used | `true` | `true` | PASS |
| (A1-C4) column still unpublished | `true` | `true` | PASS |
| A1-C4 derived, not reported unavailable | `true` | `true` | PASS |

## competitor

| check | expected | actual | |
|---|---|---|---|
| A1-A3 | `1.76` | `1.76` | PASS |
| A1-C4 scenario 2 | `12` | `12` | PASS |
| EPD valid to | `14.03.2029` | `14.03.2029` | PASS |
| scenario description unavailable | `` | `` | PASS |

## raised-floor-system

| check | expected | actual | |
|---|---|---|---|
| pedestal excluded | `false` | `false` | PASS |
| combined A1-C4 == floor A1-C4 | `3.4907` | `3.4907` | PASS |
| combined D == floor D | `-29.9` | `-29.9` | PASS |
| pedestal included | `true` | `true` | PASS |
| combined A1-A3 | `-20.23134656495647` | `-20.23134656495647` | PASS |
| combined A1-C4 | `6.010815284083159` | `6.010815284083159` | PASS |
| floor and pedestal reported separately | `true` | `true` | PASS |

## retrieval

| check | expected | actual | |
|---|---|---|---|
| no match for unknown product | `0` | `0` | PASS |
| boden catalogue retrieved | `boden` | `boden` | PASS |
| formatted block is grounded | `true` | `true` | PASS |
| overview lists every module | `true` | `true` | PASS |
| product retrieved | `LIGNA` | `LIGNA` | PASS |

## localization

| check | expected | actual | |
|---|---|---|---|
| ceiling DE scenario count | `2` | `2` | PASS |
| ceiling DE D scenario 2 still resolved | `-17.74` | `-17.74` | PASS |
| ceiling DE description reported missing, not faked | `` | `` | PASS |
| stutzen DE scenario count | `1` | `1` | PASS |
| stutzen DE impacts still modelled | `true` | `true` | PASS |
| clean-room DE scenario 1 description | `Wenn das Metalldeckensystem das Ende seiner Lebensdauer erreicht, werden 95 % der Stahlkomponenten an eine externe Recyclinganlage weitergeleitet. Die verbleibenden 5 %, bestehend aus nicht recycelbaren Komponenten und Prozessverlusten wie Vlieseinlagen und Oberflächenbeschichtungen, werden auf Deponien entsorgt. Dies ist das herkömmliche End-of-Life-Szenario für Lindner LMD-Stahldeckensysteme.` | `Wenn das Metalldeckensystem das Ende seiner Lebensdauer erreicht, werden 95 % der Stahlkomponenten an eine externe Recyclinganlage weitergeleitet. Die verbleibenden 5 %, bestehend aus nicht recycelbaren Komponenten und Prozessverlusten wie Vlieseinlagen und Oberflächenbeschichtungen, werden auf Deponien entsorgt. Dies ist das herkömmliche End-of-Life-Szenario für Lindner LMD-Stahldeckensysteme.` | PASS |

## catalog

| check | expected | actual | |
|---|---|---|---|
| boden has products | `true` | `true` | PASS |
| boden has families | `true` | `true` | PASS |
| ceiling has products | `true` | `true` | PASS |
| ceiling has families | `true` | `true` | PASS |
| clean-room has products | `true` | `true` | PASS |
| clean-room has families | `true` | `true` | PASS |
| competitor has products | `true` | `true` | PASS |
| competitor has families | `true` | `true` | PASS |
| other has products | `true` | `true` | PASS |
| other has families | `true` | `true` | PASS |
| stutzen has products | `true` | `true` | PASS |
| stutzen has families | `true` | `true` | PASS |
| wall has products | `true` | `true` | PASS |
| wall has families | `true` | `true` | PASS |

## a1c4

| check | expected | actual | |
|---|---|---|---|
| scenario 1 A1-C4 equals the module sum | `19.9929` | `19.9929` | PASS |
| scenario 1 A1-C4 exact | `19.9929` | `19.9929` | PASS |
| scenario 1 A1-C4 at 2dp (UI/PDF form) | `19.99` | `19.99` | PASS |
| scenario 1 net carbon exact | `16.1929` | `16.1929` | PASS |
| scenario 1 net carbon at 2dp (UI/PDF form) | `16.19` | `16.19` | PASS |
| scenario 2 A1-C4 exact | `23.568` | `23.568` | PASS |
| scenario 2 A1-C4 at 2dp (UI/PDF form) | `23.57` | `23.57` | PASS |
| scenario 2 net carbon exact | `10.568` | `10.568` | PASS |
| scenario 2 net carbon at 2dp (UI/PDF form) | `10.57` | `10.57` | PASS |
| Module D still read from its own column | `-3.8` | `-3.8` | PASS |
| D is not part of A1-C4 | `true` | `true` | PASS |
| net carbon is exactly A1-C4 + D | `16.1929` | `16.1929` | PASS |
| impacts.csv (A1-C4) column is still unpublished | `true` | `true` | PASS |
| boden A1-C4 from the published column | `3.4907` | `3.4907` | PASS |
| boden scenario 2 A1-C4 from the published column | `3.84265` | `3.84265` | PASS |
| wall A1-C4 from the published column | `108.141` | `108.141` | PASS |
| competitor scenarios with a published total | `true` | `true` | PASS |
| competitor published totals unchanged | `0` | `0` | PASS |
| competitor incomplete scenarios examined | `true` | `true` | PASS |
| competitor incomplete scenarios still unavailable | `0` | `0` | PASS |
| Other scenarios compared against the UI/PDF formula | `true` | `true` | PASS |
| Other scenarios where ARIA differs from UI/PDF | `0` | `0` | PASS |

## images

| check | expected | actual | |
|---|---|---|---|
| other product image reported as unavailable | `` | `` | PASS |
| other LCA report reported as unavailable | `` | `` | PASS |
| other isPlaceholder rejects TODO sentences | `true` | `true` | PASS |
| competitor images referenced | `true` | `true` | PASS |
| competitor images still missing (content-team input) | `15` | `15` | PASS |
| missing competitor assets | `(informational)` | `knauf.png, kingspan.png, nesite.png, jameshardley.png, jvp.png, armstrong.png, rockfon.png, saintgobain.png, hunterdouglas.png, dormahuppe.png, modernfold.png, assaabloy.png, gyproc.png, buzon.png, eterno.png` | PASS |

## self-discovery

| check | expected | actual | |
|---|---|---|---|
| manifest was read (not a dev fallback) | `manifest` | `manifest` | PASS |
| manifest is generated, not hand-written | `true` | `true` | PASS |
| served modules == manifest modules | `boden,ceiling,clean-room,competitor,other,stutzen,wall` | `boden,ceiling,clean-room,competitor,other,stutzen,wall` | PASS |
| manifest references no missing file | `` | `` | PASS |
| manifest carries structure only, no product rows | `true` | `true` | PASS |
| no product-family name appears in compass-knowledge.js | `` | `` | PASS |
| no per-module conditional branching | `` | `` | PASS |
| family appears in the catalogue | `true` | `true` | PASS |
| product type discovered | `TEST_PRODUCT` | `TEST_PRODUCT` | PASS |
| variant discovered | `TEST_VARIANT` | `TEST_VARIANT` | PASS |
| product resolves | `true` | `true` | PASS |
| scenario discovered | `TEST_SCENARIO` | `TEST_SCENARIO` | PASS |
| scenario description discovered | `true` | `true` | PASS |
| impacts discovered (A1-A3) | `10` | `10` | PASS |
| impacts discovered (D) | `-9` | `-9` | PASS |
| A1-C4 discovered | `25` | `25` | PASS |
| EPD discovered | `test-epd.pdf` | `test-epd.pdf` | PASS |
| EPD dates discovered | `01.01.2026` | `01.01.2026` | PASS |
| LCA report discovered | `test-lca.pdf` | `test-lca.pdf` | PASS |
| module description discovered | `true` | `true` | PASS |
| search finds the new product | `true` | `true` | PASS |
| family name routes to its module | `boden` | `boden` | PASS |
| grounded facts mention the new product | `true` | `true` | PASS |
| grounded facts carry its impacts | `true` | `true` | PASS |
| overlay removed again | `false` | `false` | PASS |

## routing

| check | expected | actual | |
|---|---|---|---|
| "Torsion Spring" routes to ceiling | `ceiling` | `ceiling` | PASS |
| "BEMO" routes to other | `other` | `other` | PASS |
| "LinCrete" routes to other | `other` | `other` | PASS |
| families checked | `true` | `true` | PASS |
| families that fail to route | `` | `` | PASS |
