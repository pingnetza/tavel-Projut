import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";

// รายการหมวดหมู่สำหรับปุ่มกดด้านบน
const CATEGORIES = [
  "ทั้งหมด",
  "ร้านอาหาร",
  "วัด",
  "ห้างสรรพสินค้า",
  "คาเฟ่",
  "ตลาด",
];

// รูปแบบข้อมูลสถานที่
type Place = {
  id: number;
  name: string | null;
  location: string | null;
  category: string | null;
  date_time: string | null;
  explain: string | null;
  image: string | null;
  average_rating: number | null;
  latitude: number | null;
  longitude: number | null;
  status: string | null;
};

// รูปแบบข้อมูลรีวิว
type Review = {
  id: number;
  location_id: number;
  reviewer_name: string;
  rating: number;
  comment: string;
  created_at: string;
};

// สรุปคะแนนรีวิว
type ReviewStat = {
  average: number;
  count: number;
};

// เรียงลำดับชื่อสถานที่: ภาษาไทย (ก-ฮ) ขึ้นก่อน ตามด้วยภาษาอังกฤษ (a-z)
const getNameLanguageGroup = (name: string): number => {
  const trimmed = name.trim();
  if (!trimmed) return 3;

  const firstLetterMatch = trimmed.match(/[\u0E01-\u0E2Ea-zA-Z]/);
  const firstChar = firstLetterMatch ? firstLetterMatch[0] : trimmed[0];

  if (/[\u0E00-\u0E7F]/.test(firstChar)) return 0; // ภาษาไทย
  if (/[a-zA-Z]/.test(firstChar)) return 1; // ภาษาอังกฤษ
  return 2; // ตัวเลขหรือสัญลักษณ์อื่นๆ
};

const comparePlaceNameThaiFirst = (a: Place, b: Place): number => {
  const nameA = (a.name ?? "").trim();
  const nameB = (b.name ?? "").trim();

  const groupA = getNameLanguageGroup(nameA);
  const groupB = getNameLanguageGroup(nameB);

  if (groupA !== groupB) {
    return groupA - groupB;
  }

  if (groupA === 0) {
    return nameA.localeCompare(nameB, "th", { sensitivity: "base" });
  }

  return nameA.localeCompare(nameB, "en", { sensitivity: "base" });
};

const DAY_MAP_THAI: Record<string, string> = {
  Mon: "จันทร์",
  Tue: "อังคาร",
  Wed: "พุธ",
  Thu: "พฤหัสบดี",
  Fri: "ศุกร์",
  Sat: "เสาร์",
  Sun: "อาทิตย์",
};

const convertAmPmToThai = (timeStr: string): string => {
  const match = timeStr.trim().match(/^(\d{1,2})(?::(\d{2}))?(AM|PM)$/i);
  if (!match) return timeStr.trim();

  let hour = parseInt(match[1], 10);
  const minute = match[2] ? parseInt(match[2], 10) : 0;
  const period = match[3].toUpperCase();

  if (period === "AM") {
    if (hour === 12) hour = 0;
  } else {
    if (hour !== 12) hour += 12;
  }

  return `${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")} น.`;
};

const formatDateTimeThai = (rawDateTime: string | null): string => {
  if (!rawDateTime || !rawDateTime.trim()) {
    return "ไม่ระบุเวลาเปิด-ปิด";
  }

  if (!rawDateTime.includes(":")) {
    return rawDateTime.trim();
  }

  return rawDateTime
    .split(",")
    .map((part) => {
      const colonIndex = part.indexOf(":");
      if (colonIndex === -1) return part.trim();

      const dayPart = part.slice(0, colonIndex).trim();
      const timePart = part.slice(colonIndex + 1).trim();

      let thaiDay = dayPart;
      if (dayPart.includes("-")) {
        const [startDay, endDay] = dayPart.split("-").map((d) => d.trim());
        const startThai = DAY_MAP_THAI[startDay];
        const endThai = DAY_MAP_THAI[endDay];
        if (startThai && endThai) {
          thaiDay = `วัน${startThai}-${endThai}`;
        }
      } else if (DAY_MAP_THAI[dayPart]) {
        thaiDay = `วัน${DAY_MAP_THAI[dayPart]}`;
      }

      let thaiTime = timePart;
      if (timePart.toLowerCase() === "closed") {
        thaiTime = "ปิดทำการ";
      } else if (timePart.includes("-")) {
        const [openStr, closeStr] = timePart.split("-").map((t) => t.trim());
        thaiTime = `${convertAmPmToThai(openStr)} - ${convertAmPmToThai(closeStr)}`;
      }

      return `${thaiDay}: ${thaiTime}`;
    })
    .join(", ");
};

export default function PlacesScreen() {
  const router = useRouter();

  const { targetId, from } = useLocalSearchParams<{
    targetId?: string;
    from?: string;
  }>();
  const flatListRef = useRef<FlatList<Place>>(null);

  // เก็บประวัติ targetId ที่จัดการไปแล้ว เพื่อไม่ให้บล็อกหรือดึงหน้าจอกลับเวลาผู้ใช้กดอย่างอื่น
  const handledTargetRef = useRef<string | null>(null);

  // ID ของสถานที่ที่ถูกเลือกเจาะจงจากหน้ารีวิวหรือ AI (แสดงบนสุดทันที ไม่ต้องเลื่อนหา)
  const [focusedPlaceId, setFocusedPlaceId] = useState<number | null>(null);

  const [places, setPlaces] = useState<Place[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("ทั้งหมด");

  // ตัวเรียงลำดับคะแนนรีวิว 1-5 ดาว
  const [selectedRatingSort, setSelectedRatingSort] = useState<number | null>(
    null,
  );
  const [showRatingSort, setShowRatingSort] = useState<boolean>(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [expandedExplains, setExpandedExplains] = useState<
    Record<number, boolean>
  >({});

  // ข้อมูล Modal รีวิว
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [modalVisible, setModalVisible] = useState(false);

  const [reviewerName, setReviewerName] = useState("");
  const [comment, setComment] = useState("");
  const [rating, setRating] = useState(5);

  const [submitting, setSubmitting] = useState(false);

  // รายการรีวิว
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);

  // คะแนนเฉลี่ยและจำนวนรีวิว
  const [reviewStats, setReviewStats] = useState<Record<number, ReviewStat>>(
    {},
  );

  const toggleExplain = (placeId: number) => {
    setExpandedExplains((prev) => ({
      ...prev,
      [placeId]: !prev[placeId],
    }));
  };

  const handleReviewerNameChange = (text: string) => {
    const filtered = text.replace(/^[^a-zA-Z\u0E00-\u0E7F]+/, "");
    setReviewerName(filtered);
  };

  // เมื่อมี targetId ส่งมาจากหน้ารีวิว/AI ให้ทำงานครั้งเดียว (ไม่ฟิกหน้าจอค้าง)
  useEffect(() => {
    if (!targetId) {
      handledTargetRef.current = null;
      return;
    }

    if (loading || places.length === 0) return;

    // ถ้าเคยจัดการ targetId รอบนี้ไปแล้ว ให้ข้ามเลย ผู้ใช้จะได้กดปุ่มอื่นได้อิสระ
    if (handledTargetRef.current === targetId) return;

    const numericId = Number(targetId);
    const exists = places.some((p) => p.id === numericId);

    if (exists) {
      handledTargetRef.current = targetId;
      setSearchQuery("");
      setSelectedCategory("ทั้งหมด");
      setSelectedRatingSort(null);
      setShowSuggestions(false);
      setFocusedPlaceId(numericId);

      // เลื่อนไปบนสุดทันทีเพื่อให้เห็นข้อมูลสถานที่นั้นโดยไม่ต้องไถจอ
      requestAnimationFrame(() => {
        flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
      });
    }
  }, [targetId, loading, places]);

  // รายการสถานที่แนะนำใกล้เคียง
  const searchSuggestions = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    if (!keyword) return [];

    const matched = places.filter((place) => {
      const placeName = (place.name ?? "").toLowerCase();
      const placeLocation = (place.location ?? "").toLowerCase();
      return placeName.includes(keyword) || placeLocation.includes(keyword);
    });

    return matched.sort((a, b) => {
      const aStarts = (a.name ?? "").toLowerCase().startsWith(keyword) ? 0 : 1;
      const bStarts = (b.name ?? "").toLowerCase().startsWith(keyword) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return comparePlaceNameThaiFirst(a, b);
    });
  }, [places, searchQuery]);

  // กรองและเรียงลำดับสถานที่
  const filteredPlaces = useMemo(() => {
    // กรณีกดมาจากชื่อสถานที่ในหน้ารีวิว: แสดงข้อมูลสถานที่นั้นขึ้นมาทันทีเป็นใบแรกสุด (ไม่ต้องเลื่อนจอยาวๆ)
    if (focusedPlaceId !== null) {
      const targetPlace = places.find((p) => p.id === focusedPlaceId);
      if (targetPlace) {
        return [targetPlace];
      }
    }

    const keyword = searchQuery.trim().toLowerCase();

    const filtered = places.filter((place) => {
      const matchesCategory =
        selectedCategory === "ทั้งหมด" ||
        place.category?.trim() === selectedCategory;

      if (!matchesCategory) return false;
      if (!keyword) return true;

      const placeName = (place.name ?? "").toLowerCase();
      const placeLocation = (place.location ?? "").toLowerCase();

      return placeName.includes(keyword) || placeLocation.includes(keyword);
    });

    // เรียงตามดาว 1-5 ดาว
    if (selectedRatingSort !== null) {
      const getAvg = (place: Place) => {
        const stat = reviewStats[place.id];
        return stat?.count > 0 ? stat.average : (place.average_rating ?? 0);
      };

      return [...filtered].sort((a, b) => {
        const avgA = getAvg(a);
        const avgB = getAvg(b);

        const hasRatingA = avgA > 0;
        const hasRatingB = avgB > 0;
        if (hasRatingA && !hasRatingB) return -1;
        if (!hasRatingA && hasRatingB) return 1;
        if (!hasRatingA && !hasRatingB) return comparePlaceNameThaiFirst(a, b);

        const isTargetA = Math.round(avgA) === selectedRatingSort ? 0 : 1;
        const isTargetB = Math.round(avgB) === selectedRatingSort ? 0 : 1;
        if (isTargetA !== isTargetB) return isTargetA - isTargetB;

        if (avgB !== avgA) return avgB - avgA;

        return comparePlaceNameThaiFirst(a, b);
      });
    }

    // ค่าเริ่มต้น: เรียงตามชื่อสถานที่ ภาษาไทย ก-ฮ ขึ้นก่อน ตามด้วยภาษาอังกฤษ a-z
    return [...filtered].sort(comparePlaceNameThaiFirst);
  }, [
    places,
    focusedPlaceId,
    selectedCategory,
    searchQuery,
    selectedRatingSort,
    reviewStats,
  ]);

  // เมื่อกดเลือกสถานที่จากรายการแนะนำใกล้เคียง
  const handleSelectSuggestion = (place: Place) => {
    setFocusedPlaceId(null);
    setSearchQuery(place.name ?? "");
    setSelectedCategory("ทั้งหมด");
    setSelectedRatingSort(null);
    setShowSuggestions(false);
    Keyboard.dismiss();
  };

  // ดึงคะแนนเฉลี่ยของทุกสถานที่
  const fetchReviewStats = async () => {
    try {
      const { data, error } = await supabase
        .from("reviews")
        .select("location_id, rating");

      if (error) throw error;

      const stats: Record<number, ReviewStat> = {};

      (data ?? []).forEach((review: any) => {
        const id = Number(review.location_id);

        if (!stats[id]) {
          stats[id] = {
            average: 0,
            count: 0,
          };
        }

        stats[id].average += Number(review.rating);
        stats[id].count += 1;
      });

      Object.keys(stats).forEach((id) => {
        const key = Number(id);
        stats[key].average = stats[key].average / stats[key].count;
      });

      setReviewStats(stats);
    } catch (err: any) {
      console.log("Review stats error:", err.message);
    }
  };

  // ดึงข้อมูลสถานที่จาก Supabase
  const fetchPlaces = async () => {
    try {
      setLoading(true);
      setError("");

      const { data, error } = await supabase
        .from("locations")
        .select("*")
        .eq("status", "approved");

      if (error) throw error;

      setPlaces(data ?? []);
      await fetchReviewStats();
    } catch (err: any) {
      console.log("Fetch error:", err);
      setError(err.message || "ไม่สามารถโหลดข้อมูลสถานที่ได้");
    } finally {
      setLoading(false);
    }
  };

  // เปิด Google Maps
  const openNavigation = async (place: Place) => {
    if (place.latitude === null || place.longitude === null) {
      Alert.alert("ไม่พบพิกัด", "สถานที่นี้ยังไม่มีข้อมูล GPS");
      return;
    }

    const url =
      `https://www.google.com/maps/dir/?api=1` +
      `&destination=${place.latitude},${place.longitude}` +
      `&travelmode=driving`;

    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert("เกิดข้อผิดพลาด", "ไม่สามารถเปิด Google Maps ได้");
    }
  };

  // เปิด Modal เขียนรีวิว
  const openReviewModal = (place: Place) => {
    setSelectedPlace(place);
    setReviewerName("");
    setComment("");
    setRating(5);
    setReviews([]);

    setModalVisible(true);
    fetchReviews(place.id);
  };

  // ดึงรีวิวของสถานที่ที่เลือก
  const fetchReviews = async (placeId: number) => {
    try {
      setLoadingReviews(true);

      const { data, error } = await supabase
        .from("reviews")
        .select("*")
        .eq("location_id", placeId)
        .order("created_at", { ascending: false });

      if (error) throw error;

      setReviews(data ?? []);
    } catch (err: any) {
      console.log("Fetch reviews error:", err.message);
      Alert.alert("ไม่สามารถโหลดรีวิวได้", err.message);
    } finally {
      setLoadingReviews(false);
    }
  };

  // ส่งรีวิว
  const submitReview = async () => {
    if (!selectedPlace) return;

    const trimmedName = reviewerName.trim();

    if (!trimmedName) {
      Alert.alert("แจ้งเตือน", "กรุณากรอกชื่อผู้รีวิว");
      return;
    }

    if (!/^[a-zA-Z\u0E00-\u0E7F]/.test(trimmedName)) {
      Alert.alert(
        "แจ้งเตือน",
        "ชื่อผู้รีวิวต้องขึ้นต้นด้วยตัวอักษรภาษาไทยหรือภาษาอังกฤษเท่านั้น",
      );
      return;
    }

    if (!comment.trim()) {
      Alert.alert("แจ้งเตือน", "กรุณาเขียนความคิดเห็น");
      return;
    }

    try {
      setSubmitting(true);

      const { error } = await supabase.from("reviews").insert({
        location_id: selectedPlace.id,
        reviewer_name: trimmedName,
        rating: rating,
        comment: comment.trim(),
      });

      if (error) throw error;

      await fetchReviews(selectedPlace.id);
      await fetchReviewStats();

      setReviewerName("");
      setComment("");
      setRating(5);

      Alert.alert("สำเร็จ", "ส่งรีวิวเรียบร้อยแล้ว");
    } catch (err: any) {
      console.log("Submit review error:", err);
      Alert.alert("ส่งรีวิวไม่สำเร็จ", err.message || "กรุณาลองอีกครั้ง");
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    fetchPlaces();
  }, []);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#2563EB" />
        <Text>กำลังโหลดข้อมูล...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{error}</Text>

        <TouchableOpacity style={styles.retryButton} onPress={fetchPlaces}>
          <Text style={styles.buttonText}>ลองอีกครั้ง</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* แถวหัวข้อด้านบน + ปุ่มย้อนกลับขวาบน */}
      <View style={styles.headerRow}>
        <Text style={styles.title}>สถานที่ท่องเที่ยว</Text>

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

      {/* ปุ่มย้อนกลับไปหน้า AI Planner (แสดงเฉพาะเมื่อกดมาจากหน้า AI) */}
      {from === "ai-planner" && (
        <TouchableOpacity
          style={styles.backToAiButton}
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.push("/ai-planner");
            }
          }}
        >
          <Text style={styles.backToAiButtonText}>
            ← กลับไปหน้า AI จัดแผนการเดินทาง
          </Text>
        </TouchableOpacity>
      )}

      {/* แถบแจ้งเตือนเมื่อเปิดดูเฉพาะสถานที่ที่กดมาจากหน้ารีวิว + ปุ่มดูสถานที่ทั้งหมด */}
      {focusedPlaceId !== null && (
        <View style={styles.focusedBanner}>
          <Text style={styles.focusedBannerText}>
            กำลังแสดงข้อมูลสถานที่ที่เลือก
          </Text>
          <TouchableOpacity
            style={styles.showAllButton}
            onPress={() => setFocusedPlaceId(null)}
          >
            <Text style={styles.showAllButtonText}>
              แสดงทั้งหมด ({places.length})
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* กล่องค้นหา + ปุ่มซอร์ตรีวิว 1-5 ดาว + รายการแนะนำสถานที่ใกล้เคียง */}
      <View style={styles.searchSection}>
        <View style={styles.searchRow}>
          <View style={styles.searchContainer}>
            <Text style={styles.searchIcon}>🔍</Text>
            <TextInput
              style={styles.searchInput}
              placeholder="พิมพ์ชื่อสถานที่ หรือ จังหวัด..."
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onFocus={() => {
                if (searchQuery.trim().length > 0) {
                  setShowSuggestions(true);
                }
              }}
              onChangeText={(text) => {
                setFocusedPlaceId(null); // ปลดล็อกเมื่อพิมพ์ค้นหา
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
                  setFocusedPlaceId(null);
                  setSearchQuery("");
                  setShowSuggestions(false);
                }}
              >
                <Text style={styles.clearButtonText}>✕</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* ปุ่มรีวิวสำหรับเปิด/ปิดตัวเรียงลำดับ 1-5 ดาว */}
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

        {/* แถบตัวเลือกเรียงลำดับจำนวนดาว 1-5 ดาว */}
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
                      setFocusedPlaceId(null); // ปลดล็อกเมื่อกดปุ่มดาว
                      setSelectedRatingSort(isSelected ? null : starCount);
                      flatListRef.current?.scrollToOffset({
                        offset: 0,
                        animated: true,
                      });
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

        {/* กล่องรายการสถานที่ใกล้เคียงที่เลื่อนหาข้อมูลได้ */}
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

      {/* แถบปุ่มเลือกหมวดหมู่ */}
      <View style={styles.categoryWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryContainer}
        >
          {CATEGORIES.map((category) => {
            const isSelected =
              focusedPlaceId === null && selectedCategory === category;
            return (
              <TouchableOpacity
                key={category}
                style={[
                  styles.categoryTab,
                  isSelected && styles.categoryTabActive,
                ]}
                onPress={() => {
                  setFocusedPlaceId(null); // ปลดล็อกทันทีเมื่อกดเลือกหมวดหมู่
                  setSelectedCategory(category);
                  setShowSuggestions(false);
                }}
              >
                <Text
                  style={[
                    styles.categoryTabText,
                    isSelected && styles.categoryTabTextActive,
                  ]}
                >
                  {category}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* รายการสถานที่ */}
      <FlatList
        ref={flatListRef}
        data={filteredPlaces}
        keyExtractor={(item) => item.id.toString()}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => setShowSuggestions(false)}
        contentContainerStyle={{ paddingBottom: 20 }}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {searchQuery.trim()
              ? `ไม่พบสถานที่ที่ตรงกับ "${searchQuery.trim()}"`
              : selectedCategory === "ทั้งหมด"
                ? "ยังไม่มีสถานที่ท่องเที่ยวที่ได้รับอนุมัติ"
                : `ไม่พบสถานที่ในหมวดหมู่ "${selectedCategory}"`}
          </Text>
        }
        renderItem={({ item }) => {
          const stat = reviewStats[item.id];
          const isFocused = item.id === focusedPlaceId;
          const isExpanded = !!expandedExplains[item.id];
          const explainText = item.explain?.trim() || "";
          const isLongExplain = explainText.length > 140;

          const average =
            stat?.count > 0 ? stat.average : (item.average_rating ?? 0);

          return (
            <View style={[styles.card, isFocused && styles.cardHighlighted]}>
              {/* รูปภาพ */}
              {item.image ? (
                <Image source={{ uri: item.image }} style={styles.image} />
              ) : (
                <View style={styles.noImage}>
                  <Text>ไม่มีรูปภาพ</Text>
                </View>
              )}

              {/* ข้อมูลสถานที่ */}
              <View style={styles.info}>
                <Text style={styles.name}>
                  {item.name ?? "ไม่มีชื่อสถานที่"}
                </Text>

                <Text style={styles.location}>
                  📍 {item.location ?? "ไม่ระบุสถานที่"}
                </Text>

                <Text style={styles.category}>
                  หมวดหมู่: {item.category ?? "ไม่ระบุ"}
                </Text>

                <Text style={styles.dateTime}>
                  🕒 เวลาเปิด-ปิด: {formatDateTimeThai(item.date_time)}
                </Text>

                {/* หัวข้อ คำอธิบาย จากคอลัมน์ explain ใน Supabase */}
                <View style={styles.explainBox}>
                  <Text style={styles.explainTitle}>คำอธิบาย</Text>
                  <Text
                    style={styles.explainContent}
                    numberOfLines={isExpanded ? undefined : 3}
                  >
                    {explainText || "ไม่มีคำอธิบายสถานที่"}
                  </Text>

                  {isLongExplain && (
                    <TouchableOpacity
                      onPress={() => toggleExplain(item.id)}
                      style={styles.readMoreBtn}
                    >
                      <Text style={styles.readMoreText}>
                        {isExpanded ? "ย่อข้อความ ▲" : "อ่านเพิ่มเติม ▼"}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                <Text style={styles.rating}>
                  ⭐ {average.toFixed(1)} ({stat?.count ?? 0} รีวิว)
                </Text>

                {/* ปุ่มเขียนรีวิว */}
                <TouchableOpacity
                  style={styles.reviewButton}
                  onPress={() => openReviewModal(item)}
                >
                  <Text style={styles.buttonText}>✍️ เขียนรีวิว</Text>
                </TouchableOpacity>

                {/* ปุ่มนำทาง */}
                <TouchableOpacity
                  style={styles.navigationButton}
                  onPress={() => openNavigation(item)}
                >
                  <Text style={styles.buttonText}>📍 นำทางไปยังสถานที่นี้</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />

      {/* Modal รีวิว */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackground}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalContainer}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.modalTitle}>เขียนรีวิว</Text>

              <Text style={styles.selectedPlace}>{selectedPlace?.name}</Text>

              <Text style={styles.label}>ชื่อผู้รีวิว</Text>

              <TextInput
                style={styles.input}
                placeholder="กรอกชื่อของคุณ (ขึ้นต้นด้วยตัวอักษร)"
                value={reviewerName}
                onChangeText={handleReviewerNameChange}
                maxLength={50}
              />

              <Text style={styles.label}>ให้คะแนนสถานที่</Text>

              <View style={styles.starContainer}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <TouchableOpacity key={star} onPress={() => setRating(star)}>
                    <Text style={styles.star}>
                      {star <= rating ? "★" : "☆"}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.ratingDescription}>
                คุณให้คะแนน {rating} จาก 5 ดาว
              </Text>

              <Text style={styles.label}>ความคิดเห็น</Text>

              <TextInput
                style={styles.commentInput}
                placeholder="เขียนความคิดเห็นเกี่ยวกับสถานที่นี้..."
                value={comment}
                onChangeText={setComment}
                multiline
                textAlignVertical="top"
                maxLength={1000}
              />

              <TouchableOpacity
                style={[styles.submitButton, submitting && { opacity: 0.6 }]}
                onPress={submitReview}
                disabled={submitting}
              >
                <Text style={styles.buttonText}>
                  {submitting ? "กำลังส่ง..." : "ส่งรีวิว"}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.closeButton}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.closeText}>ปิดหน้าต่าง</Text>
              </TouchableOpacity>

              <View style={styles.reviewList}>
                <Text style={styles.label}>รีวิวจากผู้ใช้งาน</Text>

                {loadingReviews ? (
                  <ActivityIndicator color="#2563EB" />
                ) : reviews.length === 0 ? (
                  <Text style={styles.empty}>
                    ยังไม่มีรีวิวสำหรับสถานที่นี้
                  </Text>
                ) : (
                  reviews.map((review) => (
                    <View key={review.id} style={styles.reviewItem}>
                      <Text style={styles.reviewerName}>
                        {review.reviewer_name}
                      </Text>

                      <Text style={styles.reviewRating}>
                        {"★".repeat(
                          Math.max(0, Math.min(5, Number(review.rating))),
                        )}
                        {"☆".repeat(
                          5 - Math.max(0, Math.min(5, Number(review.rating))),
                        )}
                      </Text>

                      <Text style={styles.reviewComment}>{review.comment}</Text>

                      <Text style={styles.reviewDate}>
                        {new Date(review.created_at).toLocaleDateString(
                          "th-TH",
                        )}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

// Styles
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F5F7FA",
    padding: 20,
  },

  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },

  title: {
    fontSize: 26,
    fontWeight: "bold",
    color: "#2563EB",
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

  backToAiButton: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1.5,
    borderColor: "#93C5FD",
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    marginBottom: 12,
    alignItems: "center",
  },

  backToAiButtonText: {
    color: "#1D4ED8",
    fontSize: 14,
    fontWeight: "bold",
  },

  // แถบแสดงสถานะเมื่อเปิดดูเฉพาะสถานที่ที่เลือก พร้อมปุ่มแสดงทั้งหมด
  focusedBanner: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#DBEAFE",
    borderWidth: 1,
    borderColor: "#93C5FD",
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 12,
  },

  focusedBannerText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#1E40AF",
    flex: 1,
  },

  showAllButton: {
    backgroundColor: "#2563EB",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },

  showAllButtonText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "bold",
  },

  searchSection: {
    position: "relative",
    zIndex: 50,
    marginBottom: 12,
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

  categoryWrapper: {
    marginBottom: 16,
  },

  categoryContainer: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },

  categoryTab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
  },

  categoryTabActive: {
    backgroundColor: "#2563EB",
    borderColor: "#2563EB",
  },

  categoryTabText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#4B5563",
  },

  categoryTabTextActive: {
    color: "#FFFFFF",
  },

  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    marginBottom: 15,
    overflow: "hidden",
    elevation: 3,
  },

  cardHighlighted: {
    borderWidth: 2.5,
    borderColor: "#2563EB",
  },

  image: {
    width: "100%",
    height: 180,
  },

  noImage: {
    width: "100%",
    height: 180,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#E5E7EB",
  },

  info: {
    padding: 15,
  },

  name: {
    fontSize: 20,
    fontWeight: "bold",
    marginBottom: 8,
  },

  location: {
    fontSize: 14,
    color: "#666",
    marginBottom: 5,
  },

  category: {
    fontSize: 14,
    color: "#666",
    marginBottom: 5,
  },

  dateTime: {
    fontSize: 14,
    color: "#4B5563",
    marginBottom: 8,
    lineHeight: 20,
  },

  explainBox: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 8,
    padding: 10,
    marginTop: 4,
    marginBottom: 10,
  },

  explainTitle: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#1E293B",
    marginBottom: 4,
  },

  explainContent: {
    fontSize: 14,
    color: "#475569",
    lineHeight: 20,
  },

  readMoreBtn: {
    marginTop: 6,
    alignSelf: "flex-start",
  },

  readMoreText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#2563EB",
  },

  rating: {
    fontSize: 15,
    marginTop: 2,
  },

  reviewButton: {
    backgroundColor: "#2563EB",
    padding: 14,
    borderRadius: 10,
    alignItems: "center",
    marginTop: 15,
  },

  navigationButton: {
    backgroundColor: "#16A34A",
    padding: 14,
    borderRadius: 10,
    alignItems: "center",
    marginTop: 10,
  },

  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  error: {
    color: "red",
    fontSize: 16,
  },

  empty: {
    textAlign: "center",
    marginTop: 15,
    marginBottom: 15,
    color: "#666",
  },

  retryButton: {
    backgroundColor: "#2563EB",
    padding: 12,
    borderRadius: 8,
    marginTop: 15,
  },

  buttonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "bold",
  },

  // Modal
  modalBackground: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 15,
  },

  modalContainer: {
    backgroundColor: "#FFFFFF",
    borderRadius: 15,
    padding: 20,
    maxHeight: "90%",
  },

  modalTitle: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#2563EB",
    marginBottom: 8,
  },

  selectedPlace: {
    fontSize: 16,
    color: "#666",
    marginBottom: 15,
  },

  label: {
    fontSize: 16,
    fontWeight: "bold",
    marginTop: 15,
    marginBottom: 8,
  },

  input: {
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    padding: 12,
    fontSize: 15,
  },

  starContainer: {
    flexDirection: "row",
    gap: 10,
  },

  star: {
    fontSize: 36,
    color: "#F59E0B",
  },

  ratingDescription: {
    fontSize: 13,
    color: "#666",
    marginTop: 5,
  },

  commentInput: {
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    padding: 12,
    height: 110,
    fontSize: 15,
  },

  submitButton: {
    backgroundColor: "#2563EB",
    padding: 14,
    borderRadius: 10,
    alignItems: "center",
    marginTop: 20,
  },

  closeButton: {
    alignItems: "center",
    padding: 12,
    marginTop: 5,
  },

  closeText: {
    color: "#666",
    fontSize: 15,
  },

  reviewList: {
    marginTop: 15,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    paddingTop: 10,
  },

  reviewItem: {
    backgroundColor: "#F5F7FA",
    padding: 12,
    borderRadius: 8,
    marginBottom: 10,
  },

  reviewerName: {
    fontSize: 15,
    fontWeight: "bold",
  },

  reviewRating: {
    color: "#F59E0B",
    fontSize: 18,
    marginTop: 3,
  },

  reviewComment: {
    fontSize: 14,
    color: "#444",
    marginTop: 5,
  },

  reviewDate: {
    fontSize: 12,
    color: "#888",
    marginTop: 8,
  },
});
