# ARIA Knowledge Matrix

Checks: 85 · Failures: 0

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
| EPD issue date | `` | `` | PASS |
| EPD file | `` | `` | PASS |
| module descriptions present | `true` | `true` | PASS |
| DE scenario 1 description | `` | `` | PASS |
| no invented EPD file | `` | `` | PASS |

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
| no EPD published | `` | `` | PASS |

## clean-room

| check | expected | actual | |
|---|---|---|---|
| family | `Clean_room_post_cap_ceilings` | `Clean_room_post_cap_ceilings` | PASS |
| scenario 1 name | `Recycling` | `Recycling` | PASS |
| scenario 2 name | `Reuse` | `Reuse` | PASS |
| A1-A3 scenario 1 | `92.28` | `92.28` | PASS |
| A1-A3 scenario 2 (A1-A3.1 column) | `92.28` | `92.28` | PASS |
| C1 scenario 2 (C1.1 column) | `0` | `0` | PASS |
| D scenario 2 | `-80.01` | `-80.01` | PASS |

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
| wall has products | `true` | `true` | PASS |
| wall has families | `true` | `true` | PASS |
| ceiling has products | `true` | `true` | PASS |
| ceiling has families | `true` | `true` | PASS |
| clean-room has products | `true` | `true` | PASS |
| clean-room has families | `true` | `true` | PASS |
| stutzen has products | `true` | `true` | PASS |
| stutzen has families | `true` | `true` | PASS |
| other has products | `true` | `true` | PASS |
| other has families | `true` | `true` | PASS |
| competitor has products | `true` | `true` | PASS |
| competitor has families | `true` | `true` | PASS |
