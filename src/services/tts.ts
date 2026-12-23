import type { ScryfallCard } from '../types';

const back = 'https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg';
const Transform = {posX:0,posY:1,posZ:0,rotX:0,rotY:180,rotZ:180,scaleX:1,scaleY:1,scaleZ:1};

export function savedObject(cards:ScryfallCard[], name:string) {
    if (!cards.length) throw new Error('No cards to export.');
    const sheets = new Map<string,number>();
    const CustomDeck:Record<number,object> = {};
    const contained = cards.map(card=>{
        const images = card.image_uris ?? card.card_faces?.[0]?.image_uris;
        const face = images?.large || images?.normal;
        if (!face) throw new Error('Missing card image for '+card.name);
        const id = sheets.get(face) ?? sheets.size+1;
        sheets.set(face,id);
        const definition = {FaceURL:face, BackURL:back, NumWidth:1, NumHeight:1, BackIsHidden:true, UniqueBack:false, Type:0};
        CustomDeck[id]=definition;
        return {Name:'CardCustom',Transform,Nickname:card.name,CardID:id*100,CustomDeck:{[id]:definition},
            Description:[card.set.toUpperCase(),card.collector_number,card._isFoil?'Foil':'',card.card_faces?.[1]?.image_uris?.large].filter(Boolean).join(' ')};
    });
    const deck = { Name:'DeckCustom', Transform, Nickname:name, CustomDeck,
        DeckIDs:contained.map(c=>c.CardID), ContainedObjects:contained };
    return {ObjectStates:[contained.length===1 ? contained[0] : deck]};
}

export function downloadPool(cards:ScryfallCard[],name:string) {
    try {
        const json = JSON.stringify(savedObject(cards,name),null,2);
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([json],{type:'application/json'}));
        link.download = name.replace(/[^a-z0-9-]+/gi,'-').slice(0,80)+'-TTS.json';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    } catch (e) { alert((e as Error).message); }
}
