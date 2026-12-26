import type { FillerTopic } from './filler';

/** The village every photo below was taken in; a story about another place never gets one of them. */
export const PHOTO_VILLAGE = 'Bát Tràng';

export interface VillagePhoto {
  /** Page name on Wikimedia Commons, without `File:`. */
  file: string;
  /** What the picture shows, in Vietnamese and English. */
  altVi: string;
  altEn: string;
}

/**
 * Photos picked by hand from Wikimedia Commons, one per filler topic. A search is not used: it ranks by words
 * and once put a pottery stall in Iran on a story about this village.
 */
export const TOPIC_PHOTOS: Record<FillerTopic['key'], VillagePhoto> = {
  'clay-preparation': {
    file: 'Bát Tràng, clay.jpg',
    altVi: 'Hai khối đất sét còn trong bao ở một xưởng gốm Bát Tràng',
    altEn: 'Two lumps of raw clay in their sacks at a Bát Tràng workshop',
  },
  'glaze-types': {
    file: 'Ceramics shop in Bát Tràng, Hanoi (1 March 2018) 50.jpg',
    altVi: 'Bình và chóe men sáng vẽ hoa văn lam, nâu trong tủ kính một cửa hàng ở Bát Tràng',
    altEn: 'Glazed vases and jars with blue and brown decoration in a Bát Tràng shop window',
  },
  firing: {
    file: 'Bát Tràng, tường than.JPG',
    altVi: 'Than nắm được đắp lên tường gạch để phơi khô ở làng Bát Tràng',
    altEn: 'Coal patties drying on a brick wall in Bát Tràng',
  },
  'ceramic-care': {
    file: 'Bát Tràng DSC 0098.JPG',
    altVi: 'Những bộ ấm chén gốm xếp trên kệ trưng bày ở Bát Tràng',
    altEn: 'Ceramic tea sets on display shelves in Bát Tràng',
  },
  'village-history': {
    file: 'Bat Trang communal house (2018) 01.jpg',
    altVi: 'Cổng đình làng Bát Tràng',
    altEn: 'The gate of the Bát Tràng communal house',
  },
  'visitor-guide': {
    file: 'Bat Trang porcelain marketplace in 2014.jpg',
    altVi: 'Dãy cửa hàng của chợ gốm Bát Tràng nhìn từ ngoài đường',
    altEn: 'The shopfronts of the Bát Tràng ceramics market seen from the street',
  },
};

/** General views of the village for imported stories, whose own press photos may not be republished. */
export const STORY_PHOTOS: readonly VillagePhoto[] = [
  {
    file: 'Bat-Trang-Ceramic-Village13.jpg',
    altVi: 'Người thợ gọt một món gốm mộc trên bàn xoay ở Bát Tràng',
    altEn: 'A potter trimming an unglazed piece on the wheel in Bát Tràng',
  },
  {
    file: 'Strato en Bát Tràng 01.jpg',
    altVi: 'Một con đường trong làng Bát Tràng',
    altEn: 'A street in Bát Tràng village',
  },
  {
    file: 'Bat-Trang-Ceramic-Village1.jpg',
    altVi: 'Người chở gốm mộc bằng xe đạp ở Bát Tràng',
    altEn: 'A man moving unglazed ware by bicycle in Bát Tràng',
  },
  {
    file: 'Bat-Trang-Ceramic-Village7.jpg',
    altVi: 'Những chiếc ấm gốm mộc chưa tráng men xếp cạnh nhau ở Bát Tràng',
    altEn: 'Rows of unglazed teapots in Bát Tràng',
  },
  {
    file: 'Bát Tràng DSC 0095.JPG',
    altVi: 'Đĩa gốm vẽ hoa văn bày trên kệ ở Bát Tràng',
    altEn: 'Painted ceramic plates on a shelf in Bát Tràng',
  },
];
