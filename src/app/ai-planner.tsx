import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../../lib/supabase";

// ตัวเลือกช่วงเวลาทริปสำเร็จรูป
const TRIP_DURATIONS = [
  "ครึ่งวันเช้า (08:00 - 12:00)",
  "ครึ่งวันบ่าย (13:00 - 18:00)",
  "1 วันเต็ม (08:30 - 18:00)",
  "2 วัน 1 คืน",
];

// ตัวเลือกวันเดินทาง (เพื่อให้ AI เช็คเวลาเปิด-ปิดใน date_time ได้แม่นยำ)
const TRAVEL_DAYS = [
  { key: "Mon", label: "จันทร์" },
  { key: "Tue", label: "อังคาร" },
  { key: "Wed", label: "พุธ" },
  { key: "Thu", label: "พฤหัสบดี" },
  { key: "Fri", label: "ศุกร์" },
  { key: "Sat", label: "เสาร์" },
  { key: "Sun", label: "อาทิตย์" },
];

// หมวดหมู่ที่สนใจ
const INTEREST_CATEGORIES = [
  "ร้านอาหาร",
  "วัด",
  "ห้างสรรพสินค้า",
  "คาเฟ่",
  "ตลาด",
];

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
};

type ItineraryStep = {
  day?: string;
  time_slot: string;
  location_id: number;
  place_name: string;
  category: string;
  reason: string;
  travel_note?: string;
};

type AIPlanResult = {
  trip_title: string;
  summary: string;
  schedule: ItineraryStep[];
};

export default function AIPlannerScreen() {
  const router = useRouter();

  // ข้อมูลสถานที่ที่ Approved จาก Supabase
  const [places, setPlaces] = useState<Place[]>([]);
  const [loadingPlaces, setLoadingPlaces] = useState(true);

  // เงื่อนไขทริปที่ผู้ใช้เลือก
  const [province, setProvince] = useState("");
  const [selectedDuration, setSelectedDuration] = useState(TRIP_DURATIONS[2]);
  const [customDuration, setCustomDuration] = useState("");
  const [selectedDay, setSelectedDay] = useState("Sat");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([
    "วัด",
    "คาเฟ่",
    "ร้านอาหาร",
  ]);
  const [extraNote, setExtraNote] = useState("");

  // สถานะการประมวลผล AI และผลลัพธ์
  const [generating, setGenerating] = useState(false);
  const [planResult, setPlanResult] = useState<AIPlanResult | null>(null);

  useEffect(() => {
    fetchApprovedPlaces();
  }, []);

  const fetchApprovedPlaces = async () => {
    try {
      setLoadingPlaces(true);
      const { data, error } = await supabase
        .from("locations")
        .select(
          "id, name, location, category, date_time, explain, image, average_rating, latitude, longitude",
        )
        .eq("status", "approved")
        .order("average_rating", { ascending: false });

      if (error) throw error;
      setPlaces(data || []);
    } catch (err: any) {
      console.log("Fetch places error:", err.message);
      Alert.alert("เกิดข้อผิดพลาด", "ไม่สามารถโหลดฐานข้อมูลสถานที่ได้");
    } finally {
      setLoadingPlaces(false);
    }
  };

  // สลับเลือก/ยกเลิกหมวดหมู่ที่สนใจ
  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat],
    );
  };

  // เปิด Google Maps นำทางไปยังสถานที่ในแผน
  const openNavigation = async (place?: Place) => {
    if (!place || place.latitude === null || place.longitude === null) {
      Alert.alert("ไม่พบพิกัด", "สถานที่นี้ยังไม่มีข้อมูลพิกัด GPS");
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

  // กดดูสถานที่ในหน้า places.tsx
  const goToPlaceDetail = (locationId: number) => {
    router.push({
      pathname: "/places",
      params: {
        targetId: String(locationId),
        from: "ai-planner",
      },
    });
  };

  // ฟังก์ชันหลัก: ส่งข้อมูลจาก Supabase ให้ Gemini AI จัดทริป (พร้อมระบบลองซ้ำและโมเดลสำรอง)
  const generateTripWithAI = async () => {
    Keyboard.dismiss();

    const apiKey = process.env.EXPO_PUBLIC_GEMINI_API_KEY;
    if (!apiKey) {
      Alert.alert(
        "ยังไม่ได้ตั้งค่า API Key",
        "กรุณาเพิ่ม EXPO_PUBLIC_GEMINI_API_KEY ในไฟล์ .env ก่อนใช้งาน",
      );
      return;
    }

    if (places.length === 0) {
      Alert.alert(
        "ไม่มีข้อมูลสถานที่",
        "ยังไม่มีสถานที่ที่ผ่านการอนุมัติในระบบ",
      );
      return;
    }

    // ระยะเวลาทริปที่ใช้จริง (ถ้าพิมพ์เองให้ใช้ค่าที่พิมพ์ ถ้าไม่ได้พิมพ์ให้ใช้ปุ่มที่เลือก)
    const finalDuration = customDuration.trim() || selectedDuration;

    // กรองสถานที่เบื้องต้นตามจังหวัดถ้าผู้ใช้ระบุ
    const trimmedProvince = province.trim().toLowerCase();
    let candidatePlaces = places;

    if (trimmedProvince) {
      const matchedByLoc = places.filter(
        (p) =>
          (p.location ?? "").toLowerCase().includes(trimmedProvince) ||
          (p.name ?? "").toLowerCase().includes(trimmedProvince),
      );
      if (matchedByLoc.length > 0) {
        candidatePlaces = matchedByLoc;
      } else {
        Alert.alert(
          "ไม่พบสถานที่ในพื้นที่ที่ระบุ",
          `ไม่พบข้อมูลสถานที่ใน "${province.trim()}" ระบบจะแนะนำจากสถานที่ทั้งหมดที่มีแทน`,
        );
      }
    }

    // เตรียมข้อมูลสถานที่แบบกระชับสำหรับส่งเข้า Context ของ AI (ป้องกัน Hallucination)
    const knowledgeBase = candidatePlaces.slice(0, 40).map((p) => ({
      id: p.id,
      name: p.name,
      location: p.location,
      category: p.category,
      open_hours: p.date_time || "ไม่ระบุ",
      rating: p.average_rating ?? 0,
      lat: p.latitude,
      lng: p.longitude,
      description: p.explain ? p.explain.slice(0, 250) : "ไม่มีคำอธิบาย",
    }));

    const dayLabel =
      TRAVEL_DAYS.find((d) => d.key === selectedDay)?.label || selectedDay;

    const prompt = `คุณคือผู้เชี่ยวชาญด้านการวางแผนท่องเที่ยวอัจฉริยะ (Smart Travel Planner)
จงจัดแผนการท่องเที่ยวโดยเลือกใช้ **เฉพาะสถานที่ที่มีอยู่ในรายการ JSON ด้านล่างนี้เท่านั้น** ห้ามแต่งชื่อสถานที่ใหม่ขึ้นเองเด็ดขาด

[เงื่อนไขของผู้เดินทาง]
- พื้นที่/จังหวัดที่ต้องการ: ${province.trim() || "ไม่จำกัดพื้นที่ (เลือกโซนที่เหมาะสมที่สุด)"}
- ระยะเวลาทริป: ${finalDuration}
- วันที่เริ่มเดินทาง: วัน${dayLabel} (${selectedDay})
- หมวดหมู่ที่สนใจ: ${selectedCategories.length > 0 ? selectedCategories.join(", ") : "ทุกหมวดหมู่"}
- ความต้องการเพิ่มเติม: ${extraNote.trim() || "ไม่มี"}

[เกณฑ์การจัดลำดับ]
1. จัดตารางให้ครบตามระยะเวลาทริป (${finalDuration}) โดยแบ่งเป็น วันที่ 1, วันที่ 2, ... ตามจำนวนวันที่ระบุ
2. ตรวจสอบเวลาเปิด-ปิด (open_hours) ให้สอดคล้องกับวันเดินทาง (${selectedDay}) และช่วงเวลาที่จัด (เช่น หลีกเลี่ยงสถานที่ที่ปิดในวันนั้น)
3. เรียงลำดับสถานที่ตามความใกล้เคียงของพิกัด (lat, lng) เพื่อไม่ให้เดินทางย้อนไปย้อนมา
4. เลือกสถานที่ที่ตรงกับคำอธิบาย (description) และความต้องการเพิ่มเติมของผู้ใช้

[ฐานข้อมูลสถานที่จริงจากระบบ]
${JSON.stringify(knowledgeBase)}

ตอบกลับเป็น JSON ตามโครงสร้างนี้เท่านั้น (ห้ามมีข้อความอื่นนอก JSON):
{
  "trip_title": "ชื่อทริปที่น่าสนใจ",
  "summary": "สรุปภาพรวมเส้นทางและเหตุผลที่จัดทริปนี้ (2-3 ประโยค)",
  "schedule": [
    {
      "day": "วันที่ 1",
      "time_slot": "09:00 - 11:00 น.",
      "location_id": 12,
      "place_name": "ชื่อสถานที่ตรงตามฐานข้อมูล",
      "category": "หมวดหมู่",
      "reason": "เหตุผลที่แนะนำจุดนี้ในเวลานี้",
      "travel_note": "คำแนะนำการเดินทางหรือการเตรียมตัวสั้นๆ"
    }
  ]
}`;

    try {
      setGenerating(true);
      setPlanResult(null);

      // ลำดับโมเดลที่จะลองเรียกใช้งาน
      const modelsToTry = ["gemini-3.5-flash", "gemini-3.5-flash-lite"];

      let data: any = null;
      let lastErrorMessage = "ไม่สามารถเชื่อมต่อ Gemini AI ได้";

      for (const modelName of modelsToTry) {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.4,
                responseMimeType: "application/json",
              },
            }),
          },
        );

        const result = await response.json();

        if (response.ok) {
          data = result;
          break;
        } else {
          lastErrorMessage =
            result?.error?.message || "ไม่สามารถเชื่อมต่อ Gemini AI ได้";
          await new Promise((resolve) => setTimeout(resolve, 1200));
        }
      }

      if (!data) {
        throw new Error(lastErrorMessage);
      }

      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        throw new Error("AI ไม่สามารถสร้างแผนการเดินทางได้ กรุณาลองใหม่");
      }

      const cleanJsonText = rawText
        .replace(/^```json\s*/i, "")
        .replace(/```\s*$/i, "")
        .trim();

      const parsed: AIPlanResult = JSON.parse(cleanJsonText);
      setPlanResult(parsed);
    } catch (error: any) {
      console.log("AI Planner Info:", error.message);
      const isHighDemand = (error.message || "")
        .toLowerCase()
        .includes("high demand");
      Alert.alert(
        isHighDemand
          ? "เซิร์ฟเวอร์ AI กำลังมีผู้ใช้งานหนาแน่น"
          : "ไม่สามารถสร้างแผนได้ในขณะนี้",
        isHighDemand
          ? "ระบบของ Google AI มีผู้ใช้งานจำนวนมากชั่วคราว กรุณากดปุ่ม '🚀 ให้ AI จัดแผนการเดินทาง' ใหม่อีกครั้งครับ"
          : error.message || "กรุณาลองใหม่อีกครั้ง",
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* ส่วนหัว + ปุ่มกลับหน้าหลัก */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>✨ AI จัดทริปท่องเที่ยว</Text>
            <Text style={styles.subtitle}>
              วิเคราะห์พิกัด เวลาเปิด-ปิด และรีวิวจากฐานข้อมูลจริง (
              {places.length} แห่ง)
            </Text>
          </View>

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

        {loadingPlaces ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color="#2563EB" />
            <Text style={styles.loadingText}>
              กำลังเตรียมฐานข้อมูลสถานที่...
            </Text>
          </View>
        ) : (
          <>
            {/* กล่องกรอกเงื่อนไขทริป */}
            <View style={styles.formCard}>
              {/* 1. จังหวัด / พื้นที่ */}
              <Text style={styles.label}>1. จังหวัด หรือโซนที่อยากไป</Text>
              <TextInput
                style={styles.input}
                placeholder="เช่น กรุงเทพ, อยุธยา (เว้นว่างได้หากให้ AI เลือกให้)"
                placeholderTextColor="#9CA3AF"
                value={province}
                onChangeText={setProvince}
              />

              {/* 2. วันที่เดินทาง */}
              <Text style={styles.label}>2. วันที่เริ่มเดินทาง</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {TRAVEL_DAYS.map((day) => {
                  const active = selectedDay === day.key;
                  return (
                    <TouchableOpacity
                      key={day.key}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setSelectedDay(day.key)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          active && styles.chipTextActive,
                        ]}
                      >
                        วัน{day.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* 3. ระยะเวลาทริป (เลือกจากปุ่ม หรือพิมพ์เองว่ากี่วันกี่คืน) */}
              <Text style={styles.label}>3. ระยะเวลาทริป</Text>
              <View style={styles.durationGrid}>
                {TRIP_DURATIONS.map((dur) => {
                  const active =
                    customDuration.trim() === "" && selectedDuration === dur;
                  return (
                    <TouchableOpacity
                      key={dur}
                      style={[
                        styles.durationBtn,
                        active && styles.durationBtnActive,
                      ]}
                      onPress={() => {
                        setSelectedDuration(dur);
                        setCustomDuration("");
                      }}
                    >
                      <Text
                        style={[
                          styles.durationText,
                          active && styles.durationTextActive,
                        ]}
                      >
                        {dur}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* ช่องพิมพ์ระบุจำนวนวัน/คืนเอง */}
              <View style={styles.customDurationRow}>
                <TextInput
                  style={[
                    styles.input,
                    styles.customDurationInput,
                    customDuration.trim() !== "" &&
                      styles.customDurationInputActive,
                  ]}
                  placeholder="หรือพิมพ์ระบุเอง เช่น 3 วัน 2 คืน, 4 วัน 3 คืน..."
                  placeholderTextColor="#9CA3AF"
                  value={customDuration}
                  onChangeText={setCustomDuration}
                />
                {customDuration.length > 0 && (
                  <TouchableOpacity
                    style={styles.clearCustomDurationBtn}
                    onPress={() => setCustomDuration("")}
                  >
                    <Text style={styles.clearCustomDurationText}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* 4. หมวดหมู่ที่ชอบ */}
              <Text style={styles.label}>4. สไตล์สถานที่ที่สนใจ</Text>
              <View style={styles.categoryWrap}>
                {INTEREST_CATEGORIES.map((cat) => {
                  const active = selectedCategories.includes(cat);
                  return (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => toggleCategory(cat)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          active && styles.chipTextActive,
                        ]}
                      >
                        {active ? `✓ ${cat}` : cat}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 5. ความต้องการเพิ่มเติม */}
              <Text style={styles.label}>5. ความต้องการเพิ่มเติม (ถ้ามี)</Text>
              <TextInput
                style={styles.noteInput}
                placeholder="เช่น เดินทางกับครอบครัว เน้นถ่ายรูปสวยๆ หรือไม่อยากเดินทางไกล..."
                placeholderTextColor="#9CA3AF"
                value={extraNote}
                onChangeText={setExtraNote}
                multiline
                textAlignVertical="top"
              />

              {/* ปุ่มให้ AI สร้างแผน */}
              <TouchableOpacity
                style={[styles.generateBtn, generating && { opacity: 0.7 }]}
                onPress={generateTripWithAI}
                disabled={generating}
              >
                {generating ? (
                  <View style={styles.generatingRow}>
                    <ActivityIndicator color="#FFFFFF" />
                    <Text style={styles.generateBtnText}>
                      AI กำลังวิเคราะห์เส้นทางและเวลาเปิด-ปิด...
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.generateBtnText}>
                    🚀 ให้ AI จัดแผนการเดินทาง
                  </Text>
                )}
              </TouchableOpacity>
            </View>

            {/* ส่วนแสดงผลลัพธ์แผนการท่องเที่ยวจาก AI */}
            {planResult && (
              <View style={styles.resultSection}>
                <View style={styles.summaryCard}>
                  <Text style={styles.resultBadge}>
                    ✨ แผนการเดินทางแนะนำโดย AI
                  </Text>
                  <Text style={styles.tripTitle}>{planResult.trip_title}</Text>
                  <Text style={styles.tripSummary}>{planResult.summary}</Text>
                </View>

                {planResult.schedule.map((step, index) => {
                  const matchedPlace = places.find(
                    (p) => p.id === Number(step.location_id),
                  );

                  return (
                    <View key={index} style={styles.stepCard}>
                      {/* แถบเวลา */}
                      <View style={styles.stepHeader}>
                        <Text style={styles.stepTime}>
                          {step.day ? `${step.day} • ` : ""}🕒 {step.time_slot}
                        </Text>
                        <Text style={styles.stepCategory}>
                          {step.category || matchedPlace?.category || "ทั่วไป"}
                        </Text>
                      </View>

                      {/* ข้อมูลสถานที่ + รูปภาพ */}
                      <View style={styles.stepBody}>
                        {matchedPlace?.image ? (
                          <Image
                            source={{ uri: matchedPlace.image }}
                            style={styles.stepImage}
                          />
                        ) : null}

                        <View style={{ flex: 1 }}>
                          <Text style={styles.stepPlaceName}>
                            จุดที่ {index + 1}:{" "}
                            {matchedPlace?.name || step.place_name}
                          </Text>

                          {matchedPlace?.location ? (
                            <Text style={styles.stepLocation}>
                              📍 {matchedPlace.location}
                            </Text>
                          ) : null}

                          {matchedPlace?.date_time ? (
                            <Text style={styles.stepHours}>
                              ⏰ เวลาเปิด-ปิด: {matchedPlace.date_time}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      {/* เหตุผลที่ AI แนะนำ */}
                      <View style={styles.reasonBox}>
                        <Text style={styles.reasonTitle}>
                          💡 คำแนะนำจาก AI:
                        </Text>
                        <Text style={styles.reasonText}>{step.reason}</Text>
                        {step.travel_note ? (
                          <Text style={styles.travelNote}>
                            🚗 {step.travel_note}
                          </Text>
                        ) : null}
                      </View>

                      {/* ปุ่มนำทาง & ดูรายละเอียดสถานที่ */}
                      {matchedPlace && (
                        <View style={styles.stepActions}>
                          <TouchableOpacity
                            style={styles.detailBtn}
                            onPress={() => goToPlaceDetail(matchedPlace.id)}
                          >
                            <Text style={styles.detailBtnText}>
                              ดูรายละเอียดสถานที่
                            </Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={styles.navBtn}
                            onPress={() => openNavigation(matchedPlace)}
                          >
                            <Text style={styles.navBtnText}>
                              📍 นำทาง Google Maps
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F5F7FA",
  },
  content: {
    padding: 20,
    paddingBottom: 60,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#2563EB",
  },
  subtitle: {
    fontSize: 13,
    color: "#6B7280",
    marginTop: 4,
  },
  backButton: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginLeft: 8,
  },
  backButtonText: {
    color: "#2563EB",
    fontSize: 14,
    fontWeight: "bold",
  },
  loadingBox: {
    padding: 40,
    alignItems: "center",
  },
  loadingText: {
    marginTop: 10,
    color: "#6B7280",
  },
  formCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    marginBottom: 20,
  },
  label: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#1F2937",
    marginTop: 12,
    marginBottom: 8,
  },
  input: {
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    color: "#111827",
  },
  chipRow: {
    flexDirection: "row",
    gap: 8,
  },
  categoryWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: "#D1D5DB",
  },
  chipActive: {
    backgroundColor: "#2563EB",
    borderColor: "#2563EB",
  },
  chipText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#374151",
  },
  chipTextActive: {
    color: "#FFFFFF",
  },
  durationGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  durationBtn: {
    width: "48.5%",
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    alignItems: "center",
  },
  durationBtnActive: {
    backgroundColor: "#EFF6FF",
    borderColor: "#2563EB",
  },
  durationText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#4B5563",
  },
  durationTextActive: {
    color: "#2563EB",
    fontWeight: "bold",
  },
  customDurationRow: {
    position: "relative",
    marginTop: 8,
    justifyContent: "center",
  },
  customDurationInput: {
    paddingRight: 38,
    fontSize: 14,
  },
  customDurationInputActive: {
    backgroundColor: "#EFF6FF",
    borderColor: "#2563EB",
  },
  clearCustomDurationBtn: {
    position: "absolute",
    right: 10,
    backgroundColor: "#E5E7EB",
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: "center",
    alignItems: "center",
  },
  clearCustomDurationText: {
    color: "#4B5563",
    fontSize: 11,
    fontWeight: "bold",
  },
  noteInput: {
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
    minHeight: 75,
    color: "#111827",
  },
  generateBtn: {
    backgroundColor: "#2563EB",
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: "center",
    marginTop: 18,
  },
  generatingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  generateBtnText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "bold",
  },
  resultSection: {
    marginTop: 4,
  },
  summaryCard: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
  },
  resultBadge: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#1D4ED8",
    marginBottom: 4,
  },
  tripTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#1E3A8A",
    marginBottom: 6,
  },
  tripSummary: {
    fontSize: 14,
    color: "#1E40AF",
    lineHeight: 20,
  },
  stepCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  stepHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 8,
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  stepTime: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#2563EB",
  },
  stepCategory: {
    fontSize: 12,
    fontWeight: "600",
    color: "#4B5563",
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  stepBody: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
  },
  stepImage: {
    width: 72,
    height: 72,
    borderRadius: 10,
    backgroundColor: "#E5E7EB",
  },
  stepPlaceName: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#111827",
  },
  stepLocation: {
    fontSize: 13,
    color: "#6B7280",
    marginTop: 3,
  },
  stepHours: {
    fontSize: 12,
    color: "#059669",
    marginTop: 3,
  },
  reasonBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  reasonTitle: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#1E293B",
    marginBottom: 2,
  },
  reasonText: {
    fontSize: 13,
    color: "#475569",
    lineHeight: 19,
  },
  travelNote: {
    fontSize: 12,
    color: "#2563EB",
    marginTop: 6,
    fontWeight: "500",
  },
  stepActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
  },
  detailBtn: {
    flex: 1,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  detailBtnText: {
    color: "#2563EB",
    fontSize: 13,
    fontWeight: "bold",
  },
  navBtn: {
    flex: 1,
    backgroundColor: "#16A34A",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  navBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "bold",
  },
});
