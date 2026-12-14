import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../../lib/supabase";

type LocationItem = {
  id: number;
  name: string;
  location: string;
  category: string;
  image: string | null;
  average_rating: number | null;
};

type ReviewItem = {
  id: number;
  location_id: number;
  reviewer_name?: string | null;
  rating: number;
  comment: string;
  created_at?: string;
  locations?: {
    name: string;
    image: string | null;
    location: string;
  } | null;
};

// จัดกลุ่มภาษาของชื่อสถานที่: ภาษาไทย (0) ขึ้นก่อน ภาษาอังกฤษ (1)
const getNameLanguageGroup = (name: string): number => {
  const trimmed = name.trim();
  if (!trimmed) return 3;

  // หาพยัญชนะไทยหรือตัวอักษรอังกฤษตัวแรก (ข้ามสระนำหน้า เช่น เ แ โ ใ ไ)
  const firstLetterMatch = trimmed.match(/[\u0E01-\u0E2Ea-zA-Z]/);
  const firstChar = firstLetterMatch ? firstLetterMatch[0] : trimmed[0];

  if (/[\u0E00-\u0E7F]/.test(firstChar)) return 0; // ภาษาไทย
  if (/[a-zA-Z]/.test(firstChar)) return 1; // ภาษาอังกฤษ
  return 2; // ตัวเลขหรือสัญลักษณ์อื่นๆ
};

// เรียงลำดับชื่อสถานที่: ภาษาไทย ก-ฮ ตามด้วยภาษาอังกฤษ a-z
const compareThaiFirst = (nameA: string, nameB: string): number => {
  const trimmedA = nameA.trim();
  const trimmedB = nameB.trim();

  const groupA = getNameLanguageGroup(trimmedA);
  const groupB = getNameLanguageGroup(trimmedB);

  if (groupA !== groupB) {
    return groupA - groupB;
  }

  if (groupA === 0) {
    return trimmedA.localeCompare(trimmedB, "th", { sensitivity: "base" });
  }

  return trimmedA.localeCompare(trimmedB, "en", { sensitivity: "base" });
};

export default function ReviewScreen() {
  const router = useRouter();

  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);

  // State สำหรับช่องค้นหาและรายการแนะนำสถานที่ใกล้เคียง
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);

  // State สำหรับปุ่มซอร์ตคะแนนรีวิว 5 4 3 2 1 (null = เรียงตามชื่อ ก-ฮ และ a-z)
  const [selectedRatingSort, setSelectedRatingSort] = useState<number | null>(
    null,
  );
  const [showRatingSort, setShowRatingSort] = useState<boolean>(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      setLoading(true);

      const { data: locData, error: locError } = await supabase
        .from("locations")
        .select("id, name, location, category, image, average_rating")
        .eq("status", "approved")
        .order("id", { ascending: false });

      if (locError) throw locError;
      setLocations(locData || []);

      const { data: revData, error: revError } = await supabase
        .from("reviews")
        .select("*, locations(name, image, location)")
        .order("id", { ascending: false });

      if (revError) throw revError;
      setReviews(revData || []);
    } catch (error: any) {
      console.error("Fetch review error:", error);
      Alert.alert("เกิดข้อผิดพลาด", error.message || "ไม่สามารถโหลดข้อมูลได้");
    } finally {
      setLoading(false);
    }
  };

  const getPlaceInfo = (review: ReviewItem) => {
    if (review.locations) return review.locations;
    const found = locations.find((l) => l.id === review.location_id);
    return found
      ? { name: found.name, image: found.image, location: found.location }
      : { name: "สถานที่ท่องเที่ยว", image: null, location: "" };
  };

  // รายการสถานที่แนะนำใกล้เคียงที่เด้งขึ้นทันทีตอนพิมพ์ (เลื่อนขึ้น-ลงได้ทั้งหมด)
  const searchSuggestions = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    if (!keyword) return [];

    const matched = locations.filter((place) => {
      const placeName = (place.name ?? "").toLowerCase();
      const placeLocation = (place.location ?? "").toLowerCase();
      return placeName.includes(keyword) || placeLocation.includes(keyword);
    });

    return matched.sort((a, b) => {
      const aStarts = (a.name ?? "").toLowerCase().startsWith(keyword) ? 0 : 1;
      const bStarts = (b.name ?? "").toLowerCase().startsWith(keyword) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return compareThaiFirst(a.name ?? "", b.name ?? "");
    });
  }, [locations, searchQuery]);

  // กรองรายการรีวิวตามคำค้นหา และเรียงลำดับ (ดาวที่เลือก 5->1 หรือชื่อสถานที่ ก-ฮ และ a-z)
  const filteredReviews = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();

    const filtered = !keyword
      ? reviews
      : reviews.filter((rev) => {
          const place = getPlaceInfo(rev);
          const placeName = (place.name ?? "").toLowerCase();
          const placeLoc = (place.location ?? "").toLowerCase();
          const reviewer = (rev.reviewer_name ?? "").toLowerCase();
          const comment = (rev.comment ?? "").toLowerCase();

          return (
            placeName.includes(keyword) ||
            placeLoc.includes(keyword) ||
            reviewer.includes(keyword) ||
            comment.includes(keyword)
          );
        });

    return [...filtered].sort((a, b) => {
      const nameA = getPlaceInfo(a).name ?? "";
      const nameB = getPlaceInfo(b).name ?? "";

      // หากมีการกดเลือกปุ่ม 5 4 3 2 1 ดาว: เอาดาวที่เลือกขึ้นก่อน แล้วเรียงมากไปน้อย
      if (selectedRatingSort !== null) {
        const ratingA = Number(a.rating) || 0;
        const ratingB = Number(b.rating) || 0;

        const isTargetA = ratingA === selectedRatingSort ? 0 : 1;
        const isTargetB = ratingB === selectedRatingSort ? 0 : 1;
        if (isTargetA !== isTargetB) return isTargetA - isTargetB;

        if (ratingB !== ratingA) return ratingB - ratingA;
      }

      // เรียงตามชื่อสถานที่ ภาษาไทย ก-ฮ ขึ้นก่อน ตามด้วยภาษาอังกฤษ a-z
      const nameCompare = compareThaiFirst(nameA, nameB);
      if (nameCompare !== 0) return nameCompare;

      // หากเป็นสถานที่เดียวกัน ให้รีวิวใหม่ล่าสุดขึ้นก่อน
      return b.id - a.id;
    });
  }, [reviews, locations, searchQuery, selectedRatingSort]);

  // เมื่อกดเลือกสถานที่จากรายการแนะนำใกล้เคียง
  const handleSelectSuggestion = (place: LocationItem) => {
    setSearchQuery(place.name ?? "");
    setSelectedRatingSort(null);
    setShowSuggestions(false);
    Keyboard.dismiss();
  };

  // ฟังก์ชันกดชื่อสถานที่ -> ไปหน้า places พร้อมส่ง ID ของสถานที่นั้น
  const handleGoToPlace = (locationId: number) => {
    router.push({
      pathname: "/places",
      params: { targetId: String(locationId) },
    });
  };

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => setShowSuggestions(false)}
      >
        {/* ส่วนหัว + ปุ่มกลับหน้าหลัก */}
        <View style={styles.headerRow}>
          <Text style={styles.title}>รีวิวสถานที่ท่องเที่ยว</Text>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => {
              if (router.canDismiss()) {
                router.dismissAll();
              } else {
                router.replace("/");
              }
            }}
          >
            <Text style={styles.backButtonText}>← หน้าหลัก</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.subtitle}>
          ความคิดเห็นและคะแนนความประทับใจจากผู้ใช้งาน ({filteredReviews.length})
        </Text>

        {/* กล่องค้นหา + ปุ่มซอร์ตดาวรีวิว 5 4 3 2 1 + รายการแนะนำสถานที่ใกล้เคียง */}
        <View style={styles.searchSection}>
          <View style={styles.searchRow}>
            <View style={styles.searchContainer}>
              <Text style={styles.searchIcon}>🔍</Text>
              <TextInput
                style={styles.searchInput}
                placeholder="ค้นหาชื่อสถานที่, จังหวัด หรือผู้รีวิว..."
                placeholderTextColor="#9CA3AF"
                value={searchQuery}
                onFocus={() => {
                  if (searchQuery.trim().length > 0) {
                    setShowSuggestions(true);
                  }
                }}
                onChangeText={(text) => {
                  setSearchQuery(text);
                  setShowSuggestions(text.trim().length > 0);
                }}
                returnKeyType="search"
                onSubmitEditing={() => setShowSuggestions(false)}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  style={styles.clearButton}
                  onPress={() => {
                    setSearchQuery("");
                    setShowSuggestions(false);
                  }}
                >
                  <Text style={styles.clearButtonText}>✕</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* ปุ่มเปิด/ปิดแถบซอร์ตดาวรีวิว 5 4 3 2 1 */}
            <TouchableOpacity
              style={[
                styles.ratingFilterButton,
                (showRatingSort || selectedRatingSort !== null) &&
                  styles.ratingFilterButtonActive,
              ]}
              onPress={() => {
                setShowRatingSort((prev) => !prev);
                setShowSuggestions(false);
                Keyboard.dismiss();
              }}
            >
              <Text
                style={[
                  styles.ratingFilterButtonText,
                  (showRatingSort || selectedRatingSort !== null) &&
                    styles.ratingFilterButtonTextActive,
                ]}
              >
                {selectedRatingSort !== null
                  ? `⭐ ${selectedRatingSort} ดาว`
                  : "⭐ รีวิว"}
              </Text>
            </TouchableOpacity>
          </View>

          {/* แถบตัวเลือกเรียงลำดับดาว 5 4 3 2 1 (กดซ้ำที่ปุ่มเดิมเพื่อยกเลิก) */}
          {showRatingSort && (
            <View style={styles.ratingOptionsBox}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.ratingOptionsContainer}
              >
                {[5, 4, 3, 2, 1].map((starCount) => {
                  const isSelected = selectedRatingSort === starCount;
                  return (
                    <TouchableOpacity
                      key={starCount}
                      style={[
                        styles.ratingOptionChip,
                        isSelected && styles.ratingOptionChipActive,
                      ]}
                      onPress={() => {
                        setSelectedRatingSort(isSelected ? null : starCount);
                      }}
                    >
                      <Text
                        style={[
                          styles.ratingOptionText,
                          isSelected && styles.ratingOptionTextActive,
                        ]}
                      >
                        {starCount} ★
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* กล่องรายการสถานที่ใกล้เคียงที่เด้งขึ้นมาขณะพิมพ์ */}
          {showSuggestions && searchQuery.trim().length > 0 && (
            <View style={styles.suggestionsBox}>
              {searchSuggestions.length > 0 ? (
                <ScrollView
                  style={styles.suggestionsScroll}
                  keyboardShouldPersistTaps="handled"
                  nestedScrollEnabled={true}
                  showsVerticalScrollIndicator={true}
                >
                  {searchSuggestions.map((item, index) => (
                    <TouchableOpacity
                      key={item.id}
                      style={[
                        styles.suggestionItem,
                        index === searchSuggestions.length - 1 && {
                          borderBottomWidth: 0,
                        },
                      ]}
                      onPress={() => handleSelectSuggestion(item)}
                    >
                      {item.image ? (
                        <Image
                          source={{ uri: item.image }}
                          style={styles.suggestionThumb}
                        />
                      ) : (
                        <View style={styles.suggestionThumbPlaceholder}>
                          <Text style={{ fontSize: 12 }}>📍</Text>
                        </View>
                      )}

                      <View style={styles.suggestionTextWrapper}>
                        <Text style={styles.suggestionName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={styles.suggestionSub} numberOfLines={1}>
                          {item.location || "ไม่ระบุจังหวัด"} •{" "}
                          {item.category || "ทั่วไป"}
                        </Text>
                      </View>

                      <Text style={styles.suggestionArrow}>↗</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : (
                <View style={styles.suggestionEmpty}>
                  <Text style={styles.suggestionEmptyText}>
                    ไม่พบสถานที่ใกล้เคียงกับ "{searchQuery.trim()}"
                  </Text>
                </View>
              )}
            </View>
          )}
        </View>

        {loading ? (
          <ActivityIndicator
            size="large"
            color="#2563EB"
            style={{ marginTop: 40 }}
          />
        ) : filteredReviews.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>
              {searchQuery.trim()
                ? `ไม่พบรีวิวที่ตรงกับ "${searchQuery.trim()}"`
                : "ยังไม่มีรีวิวในขณะนี้"}
            </Text>
          </View>
        ) : (
          filteredReviews.map((rev) => {
            const place = getPlaceInfo(rev);
            return (
              <View key={rev.id} style={styles.reviewCard}>
                <View style={styles.reviewPlaceHeader}>
                  <Image
                    source={{
                      uri:
                        place.image ||
                        "https://via.placeholder.com/150?text=No+Image",
                    }}
                    style={styles.reviewPlaceImage}
                    resizeMode="cover"
                  />
                  <View style={styles.reviewPlaceInfo}>
                    {/* กดที่ชื่อสถานที่เพื่อไปหน้า places และเลื่อนไปหานั้น */}
                    <TouchableOpacity
                      onPress={() => handleGoToPlace(rev.location_id)}
                      activeOpacity={0.6}
                    >
                      <Text
                        style={styles.reviewPlaceNameLink}
                        numberOfLines={1}
                      >
                        {place.name} ↗
                      </Text>
                    </TouchableOpacity>

                    {place.location ? (
                      <Text style={styles.reviewPlaceLoc} numberOfLines={1}>
                        📍 {place.location}
                      </Text>
                    ) : null}
                    <Text style={styles.reviewStars}>
                      {"★".repeat(rev.rating)}
                      {"☆".repeat(5 - rev.rating)} ({rev.rating}/5)
                    </Text>
                  </View>
                </View>

                <Text style={styles.reviewComment}>{rev.comment}</Text>
                <Text style={styles.reviewAuthor}>
                  โดย: {rev.reviewer_name || "ผู้เยี่ยมชม"}
                </Text>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F5F7FA",
  },
  content: {
    padding: 20,
    paddingBottom: 50,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#2563EB",
    flexShrink: 1,
  },
  backButton: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  backButtonText: {
    color: "#2563EB",
    fontSize: 14,
    fontWeight: "bold",
  },
  subtitle: {
    fontSize: 14,
    color: "#6B7280",
    marginBottom: 14,
  },

  // ส่วนค้นหา + ปุ่มซอร์ตรีวิว + รายการแนะนำลอยด้านบน
  searchSection: {
    position: "relative",
    zIndex: 50,
    marginBottom: 16,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 46,
  },
  searchIcon: {
    fontSize: 16,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: "#111827",
    paddingVertical: 8,
  },
  clearButton: {
    backgroundColor: "#E5E7EB",
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 6,
  },
  clearButtonText: {
    color: "#4B5563",
    fontSize: 12,
    fontWeight: "bold",
  },
  ratingFilterButton: {
    height: 46,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    justifyContent: "center",
    alignItems: "center",
  },
  ratingFilterButtonActive: {
    backgroundColor: "#FEF3C7",
    borderColor: "#F59E0B",
  },
  ratingFilterButtonText: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#4B5563",
  },
  ratingFilterButtonTextActive: {
    color: "#B45309",
  },
  ratingOptionsBox: {
    marginTop: 8,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#FDE68A",
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  ratingOptionsContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  ratingOptionChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  ratingOptionChipActive: {
    backgroundColor: "#F59E0B",
    borderColor: "#F59E0B",
  },
  ratingOptionText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#4B5563",
  },
  ratingOptionTextActive: {
    color: "#FFFFFF",
  },

  // กล่องรายการแนะนำสถานที่ใกล้เคียง (เลื่อนได้)
  suggestionsBox: {
    position: "absolute",
    top: 50,
    left: 0,
    right: 0,
    maxHeight: 240,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    overflow: "hidden",
    zIndex: 100,
  },
  suggestionsScroll: {
    maxHeight: 240,
  },
  suggestionItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
    backgroundColor: "#FFFFFF",
  },
  suggestionThumb: {
    width: 38,
    height: 38,
    borderRadius: 8,
    marginRight: 10,
    backgroundColor: "#E5E7EB",
  },
  suggestionThumbPlaceholder: {
    width: 38,
    height: 38,
    borderRadius: 8,
    marginRight: 10,
    backgroundColor: "#EFF6FF",
    justifyContent: "center",
    alignItems: "center",
  },
  suggestionTextWrapper: {
    flex: 1,
    paddingRight: 8,
  },
  suggestionName: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#1F2937",
  },
  suggestionSub: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },
  suggestionArrow: {
    fontSize: 14,
    color: "#2563EB",
    fontWeight: "bold",
  },
  suggestionEmpty: {
    padding: 14,
    alignItems: "center",
  },
  suggestionEmptyText: {
    fontSize: 13,
    color: "#6B7280",
  },

  reviewCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  reviewPlaceHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  reviewPlaceImage: {
    width: 68,
    height: 68,
    borderRadius: 10,
    backgroundColor: "#E5E7EB",
  },
  reviewPlaceInfo: {
    flex: 1,
  },
  reviewPlaceNameLink: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#2563EB",
    textDecorationLine: "underline",
  },
  reviewPlaceLoc: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },
  reviewStars: {
    fontSize: 14,
    color: "#F59E0B",
    fontWeight: "bold",
    marginTop: 4,
  },
  reviewComment: {
    fontSize: 14,
    color: "#374151",
    marginTop: 10,
    lineHeight: 20,
  },
  reviewAuthor: {
    fontSize: 12,
    color: "#9CA3AF",
    marginTop: 8,
    textAlign: "right",
  },
  emptyBox: {
    backgroundColor: "#FFFFFF",
    padding: 24,
    borderRadius: 12,
    alignItems: "center",
  },
  emptyText: {
    color: "#6B7280",
    fontSize: 15,
  },
});
