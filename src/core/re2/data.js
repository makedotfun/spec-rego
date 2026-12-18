// Unicode 17.0 names and range counts from Go 1.27.4 unicode/tables.go (The Go Authors, BSD-3-Clause).
// Case cycles where using a single-rune lowercase, then uppercase, would differ from unicode.SimpleFold.
// Adapted from Go (BSD-3-Clause, Copyright The Go Authors).
export const exceptions = [
  'KkK Ssſ µΜμ ÅåÅ ßẞ ı Ǆǅǆ Ǉǈǉ Ǌǋǌ Ǳǲǳ ͅΙιι ΐΐ Ββϐ Εεϵ Θθϑϴ Κκϰ Ππϖ Ρρϱ Σςσ Φφϕ ΩωΩ ΰΰ Ввᲀ Ддᲁ Ооᲂ Ссᲃ Ттᲄᲅ',
  'Ъъᲆ Ѣѣᲇ ᲈꙊꙋ Ṡṡẛ ᾀᾈ ᾁᾉ ᾂᾊ ᾃᾋ ᾄᾌ ᾅᾍ ᾆᾎ ᾇᾏ ᾐᾘ ᾑᾙ ᾒᾚ ᾓᾛ ᾔᾜ ᾕᾝ ᾖᾞ ᾗᾟ ᾠᾨ ᾡᾩ ᾢᾪ ᾣᾫ ᾤᾬ ᾥᾭ ᾦᾮ ᾧᾯ ᾳᾼ ῃῌ ῳῼ ﬅﬆ',
].join(' ').split(' ');

export const categories = [
  'C:741 Cc:2 Cf:21 Cn:735 Co:3 Cs:1 L:684 LC:144 Ll:664 Lm:79 Lo:537 Lt:10 Lu:655 M:327 Mc:193 Me:5 Mn:365',
  'N:146 Nd:72 Nl:13 No:72 P:199 Pc:6 Pd:20 Pe:76 Pf:10 Pi:11 Po:194 Ps:79 S:242 Sc:21 Sk:31 Sm:67 So:193 Z:8',
  'Zl:1 Zp:1 Zs:7',
].join(' ').split(' ');

export const scripts = [
  'Adlam:3 Ahom:3 Anatolian_Hieroglyphs:1 Arabic:56 Armenian:4 Avestan:2 Balinese:2 Bamum:2 Bassa_Vah:2',
  'Batak:2 Bengali:14 Beria_Erfe:2 Bhaiksuki:4 Bopomofo:3 Brahmi:3 Braille:1 Buginese:2 Buhid:1',
  'Canadian_Aboriginal:3 Carian:1 Caucasian_Albanian:2 Chakma:2 Cham:4 Cherokee:3 Chorasmian:1 Common:176',
  'Coptic:3 Cuneiform:4 Cypriot:6 Cypro_Minoan:1 Cyrillic:10 Deseret:1 Devanagari:5 Dives_Akuru:8 Dogra:1',
  'Duployan:5 Egyptian_Hieroglyphs:2 Elbasan:1 Elymaic:1 Ethiopic:36 Garay:3 Georgian:10 Glagolitic:6',
  'Gothic:1 Grantha:15 Greek:36 Gujarati:14 Gunjala_Gondi:6 Gurmukhi:16 Gurung_Khema:1 Han:21 Hangul:14',
  'Hanifi_Rohingya:2 Hanunoo:1 Hatran:3 Hebrew:9 Hiragana:6 Imperial_Aramaic:2 Inherited:30',
  'Inscriptional_Pahlavi:2 Inscriptional_Parthian:2 Javanese:3 Kaithi:2 Kannada:13 Katakana:14 Kawi:3',
  'Kayah_Li:2 Kharoshthi:8 Khitan_Small_Script:3 Khmer:4 Khojki:2 Khudawadi:2 Kirat_Rai:1 Lao:11 Latin:36',
  'Lepcha:3 Limbu:5 Linear_A:3 Linear_B:7 Lisu:2 Lycian:1 Lydian:2 Mahajani:1 Makasar:1 Malayalam:7 Mandaic:2',
  'Manichaean:2 Marchen:3 Masaram_Gondi:7 Medefaidrin:1 Meetei_Mayek:3 Mende_Kikakui:2 Meroitic_Cursive:3',
  'Meroitic_Hieroglyphs:1 Miao:3 Modi:2 Mongolian:6 Mro:3 Multani:5 Myanmar:4 Nabataean:2 Nag_Mundari:1',
  'Nandinagari:3 New_Tai_Lue:4 Newa:2 Nko:2 Nushu:2 Nyiakeng_Puachue_Hmong:4 Ogham:1 Ol_Chiki:1 Ol_Onal:2',
  'Old_Hungarian:3 Old_Italic:2 Old_North_Arabian:1 Old_Permic:1 Old_Persian:2 Old_Sogdian:1',
  'Old_South_Arabian:1 Old_Turkic:1 Old_Uyghur:1 Oriya:14 Osage:2 Osmanya:2 Pahawh_Hmong:5 Palmyrene:1',
  'Pau_Cin_Hau:1 Phags_Pa:1 Phoenician:2 Psalter_Pahlavi:3 Rejang:2 Runic:2 Samaritan:2 Saurashtra:2',
  'Sharada:2 Shavian:1 Siddham:2 Sidetic:1 SignWriting:3 Sinhala:13 Sogdian:1 Sora_Sompeng:2 Soyombo:1',
  'Sundanese:2 Sunuwar:2 Syloti_Nagri:1 Syriac:4 Tagalog:2 Tagbanwa:3 Tai_Le:2 Tai_Tham:5 Tai_Viet:2 Tai_Yo:3',
  'Takri:2 Tamil:18 Tangsa:2 Tangut:4 Telugu:13 Thaana:1 Thai:2 Tibetan:7 Tifinagh:3 Tirhuta:2 Todhri:1',
  'Tolong_Siki:2 Toto:1 Tulu_Tigalari:11 Ugaritic:2 Vai:1 Vithkuqi:8 Wancho:2 Warang_Citi:2 Yezidi:3 Yi:2',
  'Zanabazar_Square:1',
].join(' ').split(' ');

export const aliases = [
  'Cased_Letter:LC Close_Punctuation:Pe Combining_Mark:M Connector_Punctuation:Pc Control:Cc',
  'Currency_Symbol:Sc Dash_Punctuation:Pd Decimal_Number:Nd Enclosing_Mark:Me Final_Punctuation:Pf Format:Cf',
  'Initial_Punctuation:Pi Letter:L Letter_Number:Nl Line_Separator:Zl Lowercase_Letter:Ll Mark:M',
  'Math_Symbol:Sm Modifier_Letter:Lm Modifier_Symbol:Sk Nonspacing_Mark:Mn Number:N Open_Punctuation:Ps',
  'Other:C Other_Letter:Lo Other_Number:No Other_Punctuation:Po Other_Symbol:So Paragraph_Separator:Zp',
  'Private_Use:Co Punctuation:P Separator:Z Space_Separator:Zs Spacing_Mark:Mc Surrogate:Cs Symbol:S',
  'Titlecase_Letter:Lt Unassigned:Cn Uppercase_Letter:Lu cntrl:Cc digit:Nd punct:P',
].join(' ').split(' ');
