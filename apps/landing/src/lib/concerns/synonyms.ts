import type { ConcernId } from '@day31/catalogue';

/**
 * Everyday wording for each catalogue concern, keyed by concern id. Edit this
 * file when Jade's catalogue changes: an id with no entry still matches its own
 * words ("sun spots" for "sun-spots"), and an entry for an id that is not in the
 * active catalogue is simply ignored.
 *
 * Write phrases as people say them, singular is fine (plurals and one letter
 * typos are handled). Filler words such as "my" and "the" are ignored, so
 * "under my eyes" matches "under eye". The longest phrase wins, so "dark spots"
 * (uneven tone) is not also read as "spots" (breakouts). A phrase can end with
 * "|!word" to mean "not when this word is in the same clause".
 *
 * Keep to wording that describes how skin looks and feels. Nothing here should
 * ever be shown back as a flaw.
 */
export const SYNONYMS: Readonly<Record<ConcernId, readonly string[]>> = {
  'dry-skin': [
    'dry', 'dry skin', 'dryness', 'dehydrated', 'dehydration', 'flaky', 'flakey', 'flaking', 'peeling',
    'tight', 'tight skin', 'skin feels tight', 'thirsty', 'parched', 'rough', 'rough patch', 'scaly',
    'smooth', 'smoother', 'smoothness', 'smoothen', 'rough skin', 'feels rough', 'sandpaper', 'chapped', 'cracked skin', 'moisture', 'needs moisture', 'lacking moisture', 'dry patch',
  ],
  'dull-skin': [
    'dull', 'dullness', 'lacklustre', 'lackluster', 'tired skin', 'tired complexion', 'tired looking skin',
    'tired looking|!eye', 'look tired|!eye', 'looks tired|!eye', 'looking tired|!eye', 'worn out skin',
    'grey', 'greyish', 'sallow', 'no glow', 'lost glow', 'lack glow', 'lacking glow', 'lacks glow', 'glow',
    'radiance', 'radiant', 'brighter', 'brighten', 'lifeless', 'drab', 'washed out', 'ashy', 'flat skin',
    'lost my glow', 'more glow', 'sluggish skin', 'glowy', 'glowing', 'glow up', 'dewy', 'luminous',
    'drained', 'look drained', 'looks drained', 'looking drained', 'less drained', 'tired all the time|!eye',
    'tired and dull', 'worn out', 'run down', 'lacking life', 'lifeless skin', 'fresher', 'fresh faced',
  ],
  dullness: ['dull', 'dullness', 'lacklustre', 'lackluster', 'tired skin', 'tired looking', 'glow', 'radiance'],
  'dark-circles': [
    'dark circle', 'dark under eye', 'dark eye', 'under eye', 'under eye bag', 'eye bag', 'bag', 'bags under',
    'puffy eye', 'puffy', 'puffiness', 'puffy under', 'tired eye', 'tired under eye', 'eyes look drained', 'baggy eye', 'baggy',
    'eye tired', 'panda eye', 'raccoon eye', 'shadow under eye', 'under eye shadow', 'eye shadow under',
    'tear trough', 'eyes look tired', 'eye puff', 'eye puffiness',
  ],
  breakouts: [
    'breakout', 'break out', 'breaking out', 'broken out', 'spot', 'spotty', 'pimple', 'pimply', 'zit',
    'acne', 'blemish', 'blackhead', 'whitehead', 'blocked pore', 'clogged pore', 'congested', 'congestion',
    'oily', 'oiliness', 'greasy', 'pore', 'large pore', 'big pore', 'open pore', 'visible pore', 'enlarged pore', 'pores',
    't zone', 'tzone', 'shiny', 'shine', 'textured skin', 'bumpy', 'bumps', 'rough texture', 'hormonal acne', 'cystic acne',
    
  ],
  'uneven-tone': [
    'red cheek', 'red face', 'red patch', 'red skin', 'rosy cheek', 'uneven tone', 'uneven skin tone', 'uneven complexion', 'uneven', 'patchy', 'blotchy', 'blotchiness',
    'pigmentation', 'hyperpigmentation', 'dark spot', 'dark mark', 'dark patch', 'dark marks', 'age spot',
    'sun spot', 'sunspot', 'melasma', 'acne mark', 'acne scar', 'acne scarring', 'post acne mark', 'red mark', 'discolouration',
    'sun damage', 'sun damaged', 'sun mark', 'sun freckle', 'even out', 'evener', 'even skin', 'even colour', 'even color', 'discoloration', 'discoloured', 'discolored', 'mark', 'scar', 'scarring', 'redness', 'flushed',
    'flushing', 
  ],
  redness: ['redness', 'red', 'flushed', 'flushing', 'blotchy', 'blotchiness'],
  'fine-lines': [
    'fine line', 'line', 'wrinkle', 'wrinkly', 'wrinkled', 'crease', 'crows feet', 'crow feet',
    'forehead line', 'frown line', 'smile line', 'laugh line', 'expression line', 'worry line', 'eleven',
    'younger', 'look younger', 'looking younger', 'youthful', 'more youthful', 'turn back time', 'anti ageing', 'anti aging', 'ageing', 'aging', 'getting older', 'look older', 'looks older', 'looking older', 'signs of ageing',
    'signs of aging', 'crepey', 'crepe', 'creased', 'lines under eye', 'under eye wrinkle', 'under eye line',
    
  ],
  hollowness: [
    'hollow', 'hollowness', 'hollowed', 'hollow cheek', 'hollow temple', 'sunken', 'sunken cheek',
    'sunken eye', 'gaunt', 'lost volume', 'losing volume', 'volume loss', 'less volume', 'lost fullness',
    'losing fullness', 'fullness', 'flat cheek', 'thin face', 'face looks thin', 'deflated', 'plumpness',
    'lost plump', 'less plump', 'plump', 'plumper', 'sunken look', 'face has thinned',
  ],
  'sagging-skin': [
    'sag', 'sagging', 'saggy', 'droop', 'drooping', 'droopy', 'loose skin', 'loosening', 'loose', 'lost firmness',
    'losing firmness', 'less firm', 'firmness', 'firm', 'firmer', 'jowl', 'jowls', 'jawline', 'jaw line',
    'lost definition', 'jaw definition', 'double chin', 'slack', 'lax', 'elasticity', 'lost elasticity',
    'hooded', 'hooded eye', 'droopy eyelid', 'lower face', 'falling',
    'bounce', 'less bounce', 'lost bounce',
  ],
  'neck-and-chest': [
    'neck', 'neck line', 'neck lines', 'neck wrinkle', 'wrinkle neck', 'line neck', 'crepey neck', 'crepe neck',
    'turkey neck', 'chest', 'decolletage', 'decollete', 'decolletage', 'necklace line',
    'tech neck', 'text neck', 'chest wrinkle', 'wrinkle chest', 'neck sag', 'saggy neck', 'sagging neck',
    'chest redness', 'neck and chest', 'upper chest', 
  ],
};
