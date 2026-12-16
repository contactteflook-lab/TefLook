type CityLocation = readonly [name: string, geo: string];

// Google Trends Explore uses legacy region codes in several countries.
const cities: Record<string, readonly CityLocation[]> = {
  MA: [["Casablanca", "MA-08"], ["Rabat", "MA-07"], ["Marrakech", "MA-11"], ["Tanger", "MA-01"], ["Fès", "MA-05"], ["Agadir", "MA-13"]],
  SA: [["Riyad", "SA-01"], ["Djeddah", "SA-02"], ["La Mecque", "SA-02"], ["Médine", "SA-03"], ["Dammam", "SA-04"], ["Taïf", "SA-02"]],
  AE: [["Dubaï", "AE-DU"], ["Abou Dabi", "AE-AZ"], ["Charjah", "AE-SH"], ["Al Aïn", "AE-AZ"], ["Ajman", "AE-AJ"], ["Ras el Khaïmah", "AE-RK"]],
  FR: [["Paris", "FR-IDF"], ["Marseille", "FR-PAC"], ["Lyon", "FR-ARA"], ["Toulouse", "FR-OCC"], ["Nice", "FR-PAC"], ["Nantes", "FR-PDL"]],
  US: [["New York", "US-NY"], ["Los Angeles", "US-CA"], ["Chicago", "US-IL"], ["Houston", "US-TX"], ["Phoenix", "US-AZ"], ["Philadelphia", "US-PA"]],
  GB: [["London", "GB-ENG"], ["Birmingham", "GB-ENG"], ["Manchester", "GB-ENG"], ["Leeds", "GB-ENG"], ["Glasgow", "GB-SCT"], ["Liverpool", "GB-ENG"]],
  CA: [["Toronto", "CA-ON"], ["Montréal", "CA-QC"], ["Vancouver", "CA-BC"], ["Calgary", "CA-AB"], ["Edmonton", "CA-AB"], ["Ottawa", "CA-ON"]],
  BE: [["Bruxelles", "BE-BRU"], ["Anvers", "BE-VAN"], ["Gand", "BE-VOV"], ["Charleroi", "BE-WHT"], ["Liège", "BE-WLG"], ["Bruges", "BE-VWV"]],
  DE: [["Berlin", "DE-BE"], ["Hamburg", "DE-HH"], ["München", "DE-BY"], ["Köln", "DE-NW"], ["Frankfurt", "DE-HE"], ["Stuttgart", "DE-BW"]],
  ES: [["Madrid", "ES-MD"], ["Barcelona", "ES-CT"], ["Valencia", "ES-VC"], ["Sevilla", "ES-AN"], ["Zaragoza", "ES-AR"], ["Málaga", "ES-AN"]],
  IT: [["Roma", "IT-62"], ["Milano", "IT-25"], ["Napoli", "IT-72"], ["Torino", "IT-21"], ["Palermo", "IT-82"], ["Genova", "IT-42"]],
  EG: [["Le Caire", "EG-C"], ["Alexandrie", "EG-ALX"], ["Gizeh", "EG-GZ"], ["Port-Saïd", "EG-PTS"], ["Suez", "EG-SUZ"], ["Mansoura", "EG-DK"]],
  TR: [["İstanbul", "TR-34"], ["Ankara", "TR-06"], ["İzmir", "TR-35"], ["Bursa", "TR-16"], ["Antalya", "TR-07"], ["Adana", "TR-01"]],
  KW: [["Koweït", "KW-KU"], ["Al Ahmadi", "KW-AH"], ["Hawally", "KW-HA"], ["Al Farwaniya", "KW-FA"], ["Al Jahra", "KW-JA"], ["Salmiya", "KW-HA"]],
  QA: [["Doha", "QA-DA"], ["Al Rayyan", "QA-RA"], ["Al Wakrah", "QA-WA"], ["Lusail", "QA-ZA"], ["Umm Salal", "QA-US"], ["Al Khor", "QA-KH"]],
  TN: [["Tunis", "TN-11"], ["Sfax", "TN-61"], ["Sousse", "TN-51"], ["Kairouan", "TN-41"], ["Bizerte", "TN-23"], ["Gabès", "TN-81"]],
  DZ: [["Alger", "DZ-16"], ["Oran", "DZ-31"], ["Constantine", "DZ-25"], ["Annaba", "DZ-23"], ["Blida", "DZ-09"], ["Sétif", "DZ-19"]],
};

export const marketCities = (country: string) => cities[country] ?? [];

const languages: Record<string, string> = {
  MA: "fr", FR: "fr", BE: "fr", TN: "fr", DZ: "fr",
  SA: "ar", AE: "ar", EG: "ar", KW: "ar", QA: "ar",
  DE: "de", ES: "es", IT: "it", TR: "tr",
};

export const marketLanguage = (country: string) => languages[country] ?? "en";
