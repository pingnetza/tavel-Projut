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
  date_time: string | null; // คอลัมน์เวลาเปิด-ปิดจาก Supabase
  explain: string | null; // คอลัมน์คำอธิบายสถานที่จาก Supabase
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

// แปลงข้อความเวลาเปิด-ปิดจากฐานข้อมูล (เช่น "Mon-Fri: 8AM - 6PM, Sat-Sun: Closed") เป็นภาษาไทย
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

  // กรณีไม่ได้เก็บในรูปแบบ "Day: Time" ให้แสดงข้อความเดิม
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

      // แปลงชื่อวัน (เช่น "Mon-Fri" -> "วันจันทร์-ศุกร์" หรือ "Mon" -> "วันจันทร์")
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

      // แปลงเวลา (เช่น "8AM - 6PM" -> "08:00 น. - 18:00 น." หรือ "Closed" -> "ปิดทำการ")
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

  // รับค่า targetId และ from ที่ส่งมาจากหน้า ai-planner หรือหน้ารีวิว และสร้าง ref สำหรับ FlatList
  const { targetId, from } = useLocalSearchParams<{
    targetId?: string;
    from?: string;
  }>();
  const flatListRef = useRef<FlatList<Place>>(null);
  const [highlightedId, setHighlightedId] = useState<number | null>(null);

  const [places, setPlaces] = useState<Place[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>(""); // คำค้นหา
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false); // เปิด/ปิดกล่องแนะนำสถานที่ใกล้เคียง
  const [selectedCategory, setSelectedCategory] = useState<string>("ทั้งหมด");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // เก็บสถานะการกด "อ่านเพิ่มเติม" ของคำอธิบายแต่ละสถานที่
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

  // สลับเปิด/ปิดข้อความคำอธิบายแบบเต็ม
  const toggleExplain = (placeId: number) => {
    setExpandedExplains((prev) => ({
      ...prev,
      [placeId]: !prev[placeId],
    }));
  };

  // กรองชื่อผู้รีวิว: ห้ามขึ้นต้นด้วยตัวเลข ตัวอักษรพิเศษ หรือช่องว่าง
  const handleReviewerNameChange = (text: string) => {
    const filtered = text.replace(/^[^a-zA-Z\u0E00-\u0E7F]+/, "");
    setReviewerName(filtered);
  };

  // รายการสถานที่แนะนำใกล้เคียงทั้งหมดที่ตรงกับคำค้นหา (เลื่อนขึ้น-ลงได้)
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
      return aStarts - bStarts;
    });
  }, [places, searchQuery]);

  // กรองสถานที่ตามคำค้นหา และหมวดหมู่ที่เลือก
  const filteredPlaces = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();

    return places.filter((place) => {
      const matchesCategory =
        selectedCategory === "ทั้งหมด" ||
        place.category?.trim() === selectedCategory;

      if (!matchesCategory) return false;
      if (!keyword) return true;

      const placeName = (place.name ?? "").toLowerCase();
      const placeLocation = (place.location ?? "").toLowerCase();

      return placeName.includes(keyword) || placeLocation.includes(keyword);
    });
  }, [places, selectedCategory, searchQuery]);

  // ฟังก์ชันเมื่อกดเลือกสถานที่จากรายการแนะนำใกล้เคียง
  const handleSelectSuggestion = (place: Place) => {
    setSearchQuery(place.name ?? "");
    setSelectedCategory("ทั้งหมด");
    setShowSuggestions(false);
    setHighlightedId(place.id);
    Keyboard.dismiss();
  };

  // เมื่อโหลดข้อมูลเสร็จและมี targetId ส่งมา ให้เลื่อน FlatList ไปยังตำแหน่งสถานที่นั้น
  useEffect(() => {
    if (!loading && targetId && places.length > 0) {
      const numericId = Number(targetId);

      if (searchQuery !== "") {
        setSearchQuery("");
        return;
      }
      if (selectedCategory !== "ทั้งหมด") {
        setSelectedCategory("ทั้งหมด");
        return;
      }

      const targetIndex = filteredPlaces.findIndex((p) => p.id === numericId);
      if (targetIndex !== -1) {
        setHighlightedId(numericId);

        const timer = setTimeout(() => {
          flatListRef.current?.scrollToIndex({
            index: targetIndex,
            animated: true,
            viewPosition: 0.1,
          });
        }, 350);

        return () => clearTimeout(timer);
      }
    }
  }, [
    loading,
    targetId,
    places,
    selectedCategory,
    searchQuery,
    filteredPlaces,
  ]);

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
        .eq("status", "approved")
        .order("created_at", { ascending: false });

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

  // โหลดข้อมูลเมื่อเปิดหน้า
  useEffect(() => {
    fetchPlaces();
  }, []);

  // กำลังโหลด
  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#2563EB" />
        <Text>กำลังโหลดข้อมูล...</Text>
      </View>
    );
  }

  // เกิดข้อผิดพลาด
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

      {/* กล่องค้นหา + รายการแนะนำสถานที่ใกล้เคียง (เลื่อนขึ้น-ลงได้) */}
      <View style={styles.searchSection}>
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
              setSearchQuery(text);
              setShowSuggestions(text.trim().length > 0);
              setHighlightedId(null);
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
                setHighlightedId(null);
              }}
            >
              <Text style={styles.clearButtonText}>✕</Text>
            </TouchableOpacity>
          )}
        </View>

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
            const isSelected = selectedCategory === category;
            return (
              <TouchableOpacity
                key={category}
                style={[
                  styles.categoryTab,
                  isSelected && styles.categoryTabActive,
                ]}
                onPress={() => {
                  setSelectedCategory(category);
                  setShowSuggestions(false);
                  setHighlightedId(null);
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
        onScrollToIndexFailed={(info) => {
          flatListRef.current?.scrollToOffset({
            offset: info.averageItemLength * info.index,
            animated: true,
          });
          setTimeout(() => {
            flatListRef.current?.scrollToIndex({
              index: info.index,
              animated: true,
              viewPosition: 0.1,
            });
          }, 250);
        }}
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
          const isHighlighted = item.id === highlightedId;
          const isExpanded = !!expandedExplains[item.id];
          const explainText = item.explain?.trim() || "";
          const isLongExplain = explainText.length > 140;

          const average =
            stat?.count > 0 ? stat.average : (item.average_rating ?? 0);

          return (
            <View
              style={[styles.card, isHighlighted && styles.cardHighlighted]}
            >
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

              {/* ชื่อผู้รีวิว */}
              <Text style={styles.label}>ชื่อผู้รีวิว</Text>

              <TextInput
                style={styles.input}
                placeholder="กรอกชื่อของคุณ (ขึ้นต้นด้วยตัวอักษร)"
                value={reviewerName}
                onChangeText={handleReviewerNameChange}
                maxLength={50}
              />

              {/* คะแนน */}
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

              {/* ความคิดเห็น */}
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

              {/* ปุ่มส่ง */}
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

              {/* รีวิวที่มีอยู่ */}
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

  // ส่วนค้นหา + รายการแนะนำลอยด้านบน
  searchSection: {
    position: "relative",
    zIndex: 50,
    marginBottom: 12,
  },

  searchContainer: {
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

  // กล่องแสดงหัวข้อ คำอธิบาย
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
