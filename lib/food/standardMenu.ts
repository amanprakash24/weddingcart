import { parseMenu } from './menuScript';

// The menu every client starts from (founder, 2 Jan 2027: "this menu is fine for everyone for now; later I will paste the text"). Items
// only: how many is always set per client. Saving a pasted menu under the same name replaces it for that business (services/foodMenu.service.ts).
export const STANDARD_MENU_NAME = 'Standard menu';

const TEXT = `Moving Snacks
Veg - Choose any One
Paneer Ball
Veg. Ball
Hara Bhara Kabab
Mini Samosa
Nest Roll
Spring Roll
Rashbhari
Mini Gulab Jamun
Mini Baby Corn
Crispy Cheese Ball
Non Veg - Choose any One
Chicken Malai Tikka
Chicken Tikka
Chicken Haryali Kabab
Chicken Chilly Dry
Fish Finger
Fish Cutlet

Welcome Drinks
Veg - Choose any One
Cream of Tomato
Veg. Hot and Sour
Veg. Sweet Corn
Cream of Carrot
Cold Drinks
Fruit Punch
Mint Mojito
Blue Lagoon
Coffee
Non Veg - Choose any One
Chicken Soup
Chicken Hot & Sour
Chicken Sweet Corn
Chicken Manchow

Hi-Tea
Choose any Three
Gol Gappa
Veg. Chowmein
Papdi Chat
Tikki Chat
Fruit Chat
Cutlet Chat
Litti Chokha
Masala Dosa
Idli Sambhar
Manchurian
Paneer Chilli
Mushroom Baby Corn Chilli

Paneer
Choose any One
Paneer Butter Masala
Shahi Paneer
Paneer Badam Pasanda
Karahi Paneer
Paneer Makhani
Khoya Paneer
Palak Cheese Kofta
Malai Kofta
Palak Paneer
Mushroom Matar
Mushroom Paneer
Paneer Lababdar Masala
Matar Paneer

Vegetables
Choose any One
Aloo-do-Pyaza
Aloo Dum Kashmiri
Aloo Stuff
Aloo Dum Chatniwala
Aloo Gobi Matar
Gobi Masala
Mix Vegetables
Vegetable Manchurian
Navratan Korma
Aloo Parwal
Kathal Kofta
Vegetable Kofta Curry
Palak Kofta
Cheese Kofta with Palak Curry
Shabnam Curry
Hara Chana Butter Masala
Tawa Tgamana
Diwani Handi
Aloo Mutter Dum

Dal
Choose any One
Chana Dal Fry
Dal Makhani
Mix Dal Tarka
Arhar Dal Fry
Dal Makhani (Urad + Rajmah)
Kabli Chana Masala
Dal Hariyali
Dal Navrattan
Dal Maharani

Pulao Khazana
Choose any One
Peas Pulao
Jeera Pulao
Navratan Pulao
Special Pulao
Veg. Dum Biryani
Veg. Fried Rice
Shahi Pulao
Keshriya Pulao
Live Rice and Pulao
Mewal Pulao
Steam Rice

Stuff Kachori
Choose any One
Stuffed Kachori
Urad Pitti Kachori
Plain Puri
Palak Puri
Hing Kachori
Matar Kachori
Luchhi Puri
Methi Puri
Mung Stuff Kachori

Tandoor
Choose any One
Butter Naan
Veg. Stuffed Naan
Paneer Stuffed Naan
Laccha Butter Paratha
Stuffed Kulcha
Masala Kulcha
Butter Roti
Khasta Roti
Paneer Paratha
Methi Paratha
Pudina Paratha
Kashmiri Naan
Missi Roti
Aloo Paratha
Onion Paratha

Dahi Items
Choose any One
Dahi Bada
Dahi Pakori
Dahi Bhalla
Khira Raita
Bundi Raita
Mix Raita
Pudina Aloo Raita
Fruit Raita
Pineapple Raita
Kaddu Raita
Mung Dal Raita

Non Veg.
Choose any Two
Chicken Curry
Chicken Latpat
Tawa Chicken (Live)
Chicken Muglai
Chicken Tandoori
Chicken Butter Masala
Chicken Rogan Josh
Chicken Korma
Chicken Karahi
Chicken Do Pyaza
Chicken Saag Wala
Masala Murg
Mutton Rogon Josh
Mutton Do Pyaza
Mutton Curry
Mutton Saag Wala
Mutton Korma
Mutton Bhuna
Mutton Keema
Mutton Kolia

Fish
Choose any One
Fish Continental
Fish Fry (Rehu)
Fish Amritsari (On Tawa)
Fish Finger
Fish Cutlet
Fish Curry
Fish Do Pyaza

Sweets
Choose any Two
Sponge Rasgulla
Ice-Cream
Gulab Jamun
Mung Dal Halwa
Gajar Halwa (Seasonal)
Imriti + Rabri
Malpuwa + Rabri

Included: Green Salad, Chatni + Papad + Pickle`;

const parsed = parseMenu(TEXT);
export const STANDARD_MENU = {
  id: 'standard',
  name: STANDARD_MENU_NAME,
  sections: parsed.sections.map((s) => ({ ...s, choose: 0 })),
  included: parsed.included,
};
