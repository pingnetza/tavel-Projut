import { useState } from "react";

import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { useRouter } from "expo-router";

import { supabase } from "../../lib/supabase";

// รายการหมวดหมู่ให้เลือก
const CATEGORIES = ["ร้านอาหาร", "วัด", "ห้างสรรพสินค้า", "คาเฟ่", "ตลาด"];

// รายชื่อวันในสัปดาห์
const DAYS_OF_WEEK = [
  { key: "Mon", thai: "จันทร์" },
  { key: "Tue", thai: "อังคาร" },
  { key: "Wed", thai: "พุธ" },
  { key: "Thu", thai: "พฤหัสบดี" },
  { key: "Fri", thai: "ศุกร์" },
  { key: "Sat", thai: "เสาร์" },
  { key: "Sun", thai: "อาทิตย์" },
];

type DaySchedule = {
  isOpen: boolean;
  openTime: string; // เก็บค่าเป็น AM/PM เช่น "8AM", "11:30PM"
  closeTime: string; // เก็บค่าเป็น AM/PM เช่น "6PM", "12AM"
};

type WeekSchedule = Record<string, DaySchedule>;

type TimeOption = {
  value: string; // ค่าที่เก็บลงฐานข้อมูล (AM/PM)
  thaiLabel: string; // ข้อความที่แสดงให้ผู้ใช้เลือก (ภาษาไทย)
};

// สร้างรายการตัวเลือกเวลาทุก 30 นาที: แสดงเป็น "08:00 น." แต่เก็บค่าเป็น "8AM"
const generateTimeOptions = (): TimeOption[] => {
  const options: TimeOption[] = [];
  for (let hour = 0; hour < 24; hour++) {
    for (const minute of [0, 30]) {
      const period = hour < 12 ? "AM" : "PM";
      const hour12 = hour % 12 === 0 ? 12 : hour % 12;
      const minuteAmPm = minute === 0 ? "" : `:${minute}`;
      const value = `${hour12}${minuteAmPm}${period}`;

      const hourThai = hour.toString().padStart(2, "0");
      const minuteThai = minute.toString().padStart(2, "0");
      const thaiLabel = `${hourThai}:${minuteThai} น.`;

      options.push({ value, thaiLabel });
    }
  }
  return options;
};

const TIME_OPTIONS = generateTimeOptions();

// แปลงค่า AM/PM กลับเป็นข้อความภาษาไทยสำหรับแสดงบนปุ่ม
const getThaiTimeLabel = (ampmValue: string): string => {
  const found = TIME_OPTIONS.find((item) => item.value === ampmValue);
  return found ? found.thaiLabel : ampmValue;
};

// ค่าเริ่มต้นของตารางเวลาแต่ละวัน
const createDefaultSchedule = (): WeekSchedule => ({
  Mon: { isOpen: true, openTime: "8AM", closeTime: "6PM" },
  Tue: { isOpen: true, openTime: "8AM", closeTime: "6PM" },
  Wed: { isOpen: true, openTime: "8AM", closeTime: "6PM" },
  Thu: { isOpen: true, openTime: "8AM", closeTime: "6PM" },
  Fri: { isOpen: true, openTime: "8AM", closeTime: "6PM" },
  Sat: { isOpen: true, openTime: "8AM", closeTime: "6PM" },
  Sun: { isOpen: true, openTime: "8AM", closeTime: "6PM" },
});

// แปลงข้อมูลตาราง 7 วัน ให้เป็นข้อความรูปแบบ "Mon-Fri: Closed, Sat-Sun: 8AM - 5PM"
const formatWeekSchedule = (schedule: WeekSchedule): string => {
  const groups: { startDay: string; endDay: string; value: string }[] = [];

  for (const day of DAYS_OF_WEEK) {
    const info = schedule[day.key];
    const value = info.isOpen
      ? `${info.openTime} - ${info.closeTime}`
      : "Closed";

    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.value === value) {
      lastGroup.endDay = day.key;
    } else {
      groups.push({
        startDay: day.key,
        endDay: day.key,
        value,
      });
    }
  }

  return groups
    .map((g) => {
      const dayLabel =
        g.startDay === g.endDay ? g.startDay : `${g.startDay}-${g.endDay}`;
      return `${dayLabel}: ${g.value}`;
    })
    .join(", ");
};

// แปลงข้อมูลตาราง 7 วัน เป็นข้อความสรุปภาษาไทยสำหรับแสดงให้ผู้ใช้ดูง่าย
const formatWeekScheduleThai = (schedule: WeekSchedule): string => {
  const groups: { startThai: string; endThai: string; value: string }[] = [];

  for (const day of DAYS_OF_WEEK) {
    const info = schedule[day.key];
    const value = info.isOpen
      ? `${getThaiTimeLabel(info.openTime)} - ${getThaiTimeLabel(info.closeTime)}`
      : "ปิดทำการ";

    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.value === value) {
      lastGroup.endThai = day.thai;
    } else {
      groups.push({
        startThai: day.thai,
        endThai: day.thai,
        value,
      });
    }
  }

  return groups
    .map((g) => {
      const dayLabel =
        g.startThai === g.endThai
          ? `วัน${g.startThai}`
          : `วัน${g.startThai}-${g.endThai}`;
      return `${dayLabel}: ${g.value}`;
    })
    .join(", ");
};

// ฟังก์ชันแปลง Base64 เป็น ArrayBuffer สำหรับอัปโหลดขึ้น Supabase Storage
const base64ToArrayBuffer = (base64: string): ArrayBuffer => {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const cleanBase64 = base64.replace(/^data:image\/\w+;base64,/, "");
  const len = cleanBase64.length;
  let bufferLength = (len * 3) / 4;

  if (cleanBase64[len - 1] === "=") bufferLength--;
  if (cleanBase64[len - 2] === "=") bufferLength--;

  const arrayBuffer = new ArrayBuffer(bufferLength);
  const bytes = new Uint8Array(arrayBuffer);

  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const encoded1 = chars.indexOf(cleanBase64[i]);
    const encoded2 = chars.indexOf(cleanBase64[i + 1]);
    const encoded3 = chars.indexOf(cleanBase64[i + 2]);
    const encoded4 = chars.indexOf(cleanBase64[i + 3]);

    bytes[p++] = (encoded1 << 2) | (encoded2 >> 4);
    if (encoded3 !== -1 && cleanBase64[i + 2] !== "=") {
      bytes[p++] = ((encoded2 & 15) << 4) | (encoded3 >> 2);
    }
    if (encoded4 !== -1 && cleanBase64[i + 3] !== "=") {
      bytes[p++] = ((encoded3 & 3) << 6) | encoded4;
    }
  }

  return arrayBuffer;
};

export default function AddPlaceScreen() {
  const router = useRouter();

  // ข้อมูลสถานที่
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState("");
  const [explain, setExplain] = useState(""); // คำอธิบายสถานที่ (บันทึกลงคอลัมน์ explain)
  const [dateTime, setDateTime] = useState("");
  const [dateTimeDisplay, setDateTimeDisplay] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");

  // State สำหรับตัวเลือกวันและเวลาเปิด-ปิด
  const [weekSchedule, setWeekSchedule] = useState<WeekSchedule>(
    createDefaultSchedule,
  );
  const [scheduleModalVisible, setScheduleModalVisible] = useState(false);
  const [timePickerTarget, setTimePickerTarget] = useState<{
    dayKey: string;
    field: "openTime" | "closeTime";
  } | null>(null);

  // Modal ต่างๆ
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);
  const [imageModalVisible, setImageModalVisible] = useState(false);
  const [locationModalVisible, setLocationModalVisible] = useState(false);

  // รูปภาพ
  const [image, setImage] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);

  // GPS
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [locationSource, setLocationSource] = useState<string>("");

  // Loading
  const [loading, setLoading] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);

  // =========================
  // ฟังก์ชันกรองข้อความตามเงื่อนไข
  // =========================

  // 1. ชื่อสถานที่: ห้ามตัวอักษรพิเศษ ยกเว้น /
  const handleNameChange = (text: string) => {
    const filtered = text.replace(/[^a-zA-Z0-9\u0E00-\u0E7F\s/]/g, "");
    setName(filtered);
  };

  // 2. ที่ตั้ง: ห้ามตัวอักษรพิเศษ ยกเว้น /, - และ .
  const handleLocationChange = (text: string) => {
    const filtered = text.replace(/[^a-zA-Z0-9\u0E00-\u0E7F\s/.-]/g, "");
    setLocation(filtered);
  };

  // 3. เบอร์โทรศัพท์: รับเฉพาะตัวเลข และจัดรูปแบบอัตโนมัติเป็น 00-000-0000 หรือ 000-000-0000
  const handlePhoneChange = (text: string) => {
    const digits = text.replace(/\D/g, "").slice(0, 10);

    if (digits.length <= 2) {
      setPhoneNumber(digits);
    } else if (digits.length <= 5) {
      setPhoneNumber(`${digits.slice(0, 2)}-${digits.slice(2)}`);
    } else if (digits.length <= 9) {
      setPhoneNumber(
        `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`,
      );
    } else {
      setPhoneNumber(
        `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 10)}`,
      );
    }
  };

  // =========================
  // จัดการวันและเวลาเปิด-ปิด
  // =========================

  const toggleDayOpen = (dayKey: string) => {
    setWeekSchedule((prev) => ({
      ...prev,
      [dayKey]: {
        ...prev[dayKey],
        isOpen: !prev[dayKey].isOpen,
      },
    }));
  };

  const selectTimeValue = (ampmValue: string) => {
    if (!timePickerTarget) return;
    const { dayKey, field } = timePickerTarget;

    setWeekSchedule((prev) => ({
      ...prev,
      [dayKey]: {
        ...prev[dayKey],
        [field]: ampmValue,
      },
    }));
    setTimePickerTarget(null);
  };

  const applyTimeToAllOpenDays = (openTime: string, closeTime: string) => {
    setWeekSchedule((prev) => {
      const updated = { ...prev };
      for (const day of DAYS_OF_WEEK) {
        if (updated[day.key].isOpen) {
          updated[day.key] = {
            ...updated[day.key],
            openTime,
            closeTime,
          };
        }
      }
      return updated;
    });
    Alert.alert(
      "คัดลอกเวลาสำเร็จ",
      `ตั้งเวลา ${getThaiTimeLabel(openTime)} - ${getThaiTimeLabel(closeTime)} ให้ทุกวันที่เปิดแล้ว`,
    );
  };

  const confirmSchedule = () => {
    const formattedAmPm = formatWeekSchedule(weekSchedule);
    const formattedThai = formatWeekScheduleThai(weekSchedule);
    setDateTime(formattedAmPm);
    setDateTimeDisplay(formattedThai);
    setScheduleModalVisible(false);
  };

  // =========================
  // 1. เปิดกล้องถ่ายรูป
  // =========================

  const takePhoto = async () => {
    setImageModalVisible(false);

    try {
      setImageLoading(true);
      const permission = await ImagePicker.requestCameraPermissionsAsync();

      if (!permission.granted) {
        Alert.alert("แจ้งเตือน", "กรุณาอนุญาตให้เข้าถึงกล้อง");
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.7,
        base64: true,
      });

      if (!result.canceled && result.assets.length > 0) {
        setImage(result.assets[0].uri);
        setImageBase64(result.assets[0].base64 || null);
      }
    } catch (error: any) {
      Alert.alert("เกิดข้อผิดพลาด", error.message);
    } finally {
      setImageLoading(false);
    }
  };

  // =========================
  // 2. เปิดแกลเลอรี่รูปภาพ
  // =========================

  const pickImageFromGallery = async () => {
    setImageModalVisible(false);

    try {
      setImageLoading(true);
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert("แจ้งเตือน", "กรุณาอนุญาตให้เข้าถึงแกลเลอรี่รูปภาพ");
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.7,
        base64: true,
      });

      if (!result.canceled && result.assets.length > 0) {
        setImage(result.assets[0].uri);
        setImageBase64(result.assets[0].base64 || null);
      }
    } catch (error: any) {
      Alert.alert("เกิดข้อผิดพลาด", error.message);
    } finally {
      setImageLoading(false);
    }
  };

  // =========================
  // 1. ตรวจจับ GPS ปัจจุบันของมือถือ
  // =========================

  const getCurrentLocation = async () => {
    setLocationModalVisible(false);

    try {
      setLocationLoading(true);

      const { status } = await Location.requestForegroundPermissionsAsync();

      if (status !== "granted") {
        Alert.alert("แจ้งเตือน", "กรุณาอนุญาตให้เข้าถึงตำแหน่ง GPS");
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      setLatitude(position.coords.latitude);
      setLongitude(position.coords.longitude);
      setLocationSource("ตำแหน่ง GPS ปัจจุบันของมือถือ");

      Alert.alert("สำเร็จ", "ตรวจจับตำแหน่ง GPS ปัจจุบันเรียบร้อยแล้ว");
    } catch (error: any) {
      Alert.alert(
        "เกิดข้อผิดพลาด",
        error.message || "ไม่สามารถตรวจจับตำแหน่งได้",
      );
    } finally {
      setLocationLoading(false);
    }
  };

  // =========================
  // 2. ค้นหาพิกัดจากชื่อสถานที่และที่ตั้ง/จังหวัดที่ผู้ใช้กรอก
  // =========================

  const searchCoordinatesByQuery = async (query: string) => {
    const url =
      `https://nominatim.openstreetmap.org/search?format=json` +
      `&q=${encodeURIComponent(query)}` +
      `&countrycodes=th&limit=1`;

    const response = await fetch(url, {
      headers: {
        "Accept-Language": "th,en",
        "User-Agent": "BangkokTravelExpoApp/1.0",
      },
    });

    if (!response.ok) {
      throw new Error("ไม่สามารถเชื่อมต่อระบบค้นหาแผนที่ได้");
    }

    const data = await response.json();
    if (Array.isArray(data) && data.length > 0) {
      return {
        lat: parseFloat(data[0].lat),
        lon: parseFloat(data[0].lon),
      };
    }

    return null;
  };

  const getLocationFromPlaceName = async () => {
    setLocationModalVisible(false);

    const trimmedName = name.trim();
    const trimmedLocation = location.trim();

    if (!trimmedName && !trimmedLocation) {
      Alert.alert(
        "แจ้งเตือน",
        "กรุณากรอก 'ชื่อสถานที่' หรือ 'ที่ตั้ง / จังหวัด' ด้านบนก่อนใช้ตัวเลือกนี้",
      );
      return;
    }

    try {
      setLocationLoading(true);

      let found: { lat: number; lon: number } | null = null;
      let usedQuery = "";

      // 1. ค้นหาจาก ชื่อสถานที่ + ที่ตั้ง/จังหวัด ควบคู่กันก่อน (แม่นยำที่สุด)
      if (trimmedName && trimmedLocation) {
        const combinedQuery = `${trimmedName} ${trimmedLocation}`;
        found = await searchCoordinatesByQuery(combinedQuery);
        if (found) usedQuery = `"${trimmedName}" (${trimmedLocation})`;
      }

      // 2. หากไม่พบ ให้ค้นหาจากชื่อสถานที่อย่างเดียว
      if (!found && trimmedName) {
        found = await searchCoordinatesByQuery(trimmedName);
        if (found) usedQuery = `"${trimmedName}"`;
      }

      // 3. หากยังไม่พบ (หรือกรอกมาเฉพาะที่ตั้ง/จังหวัด) ให้ค้นหาจากที่ตั้ง/จังหวัด
      if (!found && trimmedLocation) {
        found = await searchCoordinatesByQuery(trimmedLocation);
        if (found) usedQuery = `ที่ตั้ง "${trimmedLocation}"`;
      }

      if (!found || isNaN(found.lat) || isNaN(found.lon)) {
        const searchLabel = [trimmedName, trimmedLocation]
          .filter(Boolean)
          .join(" ");
        Alert.alert(
          "ไม่พบพิกัดสถานที่",
          `ไม่พบตำแหน่งของ "${searchLabel}" กรุณาลองพิมพ์ชื่อสถานที่หรือที่ตั้ง/จังหวัดให้ชัดเจนขึ้น`,
        );
        return;
      }

      setLatitude(found.lat);
      setLongitude(found.lon);
      setLocationSource(`ค้นหาจาก${usedQuery}`);

      Alert.alert("สำเร็จ", `พบพิกัดของ ${usedQuery} เรียบร้อยแล้ว`);
    } catch (error: any) {
      Alert.alert(
        "เกิดข้อผิดพลาด",
        error.message || "ไม่สามารถค้นหาพิกัดจากชื่อสถานที่และที่ตั้งได้",
      );
    } finally {
      setLocationLoading(false);
    }
  };

  // =========================
  // บันทึกข้อมูลสถานที่ส่งไปที่ Supabase
  // =========================

  const submitPlace = async () => {
    if (loading) return;

    if (!name.trim() || !location.trim() || !category.trim()) {
      Alert.alert("แจ้งเตือน", "กรุณากรอกชื่อสถานที่ ที่ตั้ง และเลือกหมวดหมู่");
      return;
    }

    if (explain.trim().length > 1000) {
      Alert.alert("แจ้งเตือน", "คำอธิบายสถานที่ต้องไม่เกิน 1,000 ตัวอักษร");
      return;
    }

    // ตรวจสอบรูปแบบเบอร์โทรศัพท์ (ถ้ามีการกรอก ต้องเป็น 00-000-0000 หรือ 000-000-0000 เท่านั้น)
    const trimmedPhone = phoneNumber.trim();
    if (
      trimmedPhone &&
      !/^(\d{2}-\d{3}-\d{4}|\d{3}-\d{3}-\d{4})$/.test(trimmedPhone)
    ) {
      Alert.alert(
        "แจ้งเตือน",
        "กรุณากรอกเบอร์โทรศัพท์ในรูปแบบ 00-000-0000 หรือ 000-000-0000",
      );
      return;
    }

    if (!image) {
      Alert.alert("แจ้งเตือน", "กรุณาอัพโหลดรูปภาพสถานที่ก่อนส่งข้อมูล");
      return;
    }

    if (latitude === null || longitude === null) {
      Alert.alert("แจ้งเตือน", "กรุณาระบุตำแหน่ง GPS ของสถานที่ก่อนส่งข้อมูล");
      return;
    }

    setLoading(true);

    let uploadedPath: string | null = null;

    try {
      // 1. แปลงไฟล์รูปภาพเป็น ArrayBuffer
      let arrayBuffer: ArrayBuffer;

      if (imageBase64) {
        arrayBuffer = base64ToArrayBuffer(imageBase64);
      } else {
        const response = await fetch(image);
        if (!response.ok) {
          throw new Error(
            "ไม่สามารถอ่านไฟล์รูปภาพได้ กรุณาเลือกรูปภาพใหม่อีกครั้ง",
          );
        }
        arrayBuffer = await response.arrayBuffer();
      }

      // 2. ตั้งชื่อไฟล์รูปภาพไม่ให้ซ้ำกัน
      const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}.jpg`;
      const filePath = `places/${fileName}`;

      // 3. อัปโหลดรูปไปที่ Supabase Storage (Bucket: imagelocations)
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from("imagelocations")
        .upload(filePath, arrayBuffer, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (uploadError) {
        throw new Error(`อัปโหลดรูปไม่สำเร็จ: ${uploadError.message}`);
      }

      uploadedPath = uploadData.path;

      // 4. ดึง Public URL ของรูปภาพที่อัปโหลด
      const { data: imageData } = supabase.storage
        .from("imagelocations")
        .getPublicUrl(uploadData.path);

      // 5. บันทึกข้อมูลทั้งหมดลงตาราง "locations" (รวมคอลัมน์ explain)
      const { error: insertError } = await supabase.from("locations").insert({
        name: name.trim(),
        location: location.trim(),
        category: category.trim(),
        explain: explain.trim() || null,
        date_time: dateTime.trim() || null,
        image: imageData.publicUrl,
        phonenumber: trimmedPhone || null,
        latitude: latitude,
        longitude: longitude,
        average_rating: 0,
        status: "pending",
      });

      if (insertError) {
        throw new Error(`บันทึกข้อมูลไม่สำเร็จ: ${insertError.message}`);
      }

      Alert.alert(
        "ส่งข้อมูลสำเร็จ",
        "เพิ่มสถานที่เรียบร้อยแล้ว ข้อมูลกำลังรอ Admin อนุมัติ",
      );

      // ล้างค่าในฟอร์มทั้งหมด
      setName("");
      setLocation("");
      setCategory("");
      setExplain("");
      setDateTime("");
      setDateTimeDisplay("");
      setWeekSchedule(createDefaultSchedule());
      setPhoneNumber("");
      setImage(null);
      setImageBase64(null);
      setLatitude(null);
      setLongitude(null);
      setLocationSource("");
    } catch (error: any) {
      if (uploadedPath) {
        await supabase.storage.from("imagelocations").remove([uploadedPath]);
      }

      console.error("Submit error:", error);
      Alert.alert(
        "เกิดข้อผิดพลาด",
        error.message || "ไม่สามารถส่งข้อมูลไปที่ Supabase ได้",
      );
    } finally {
      setLoading(false);
    }
  };

  // =========================
  // UI
  // =========================

  const firstOpenDay = DAYS_OF_WEEK.find((d) => weekSchedule[d.key].isOpen);
  const selectedDayThai =
    DAYS_OF_WEEK.find((d) => d.key === timePickerTarget?.dayKey)?.thai || "";

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets={true}
      >
        {/* แถวหัวข้อด้านบน + ปุ่มย้อนกลับขวาบน */}
        <View style={styles.headerRow}>
          <Text style={styles.title}>เพิ่มสถานที่ท่องเที่ยว</Text>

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
          แนะนำสถานที่ท่องเที่ยวให้คนอื่นได้รู้จัก
        </Text>

        {/* ชื่อสถานที่ */}
        <Text style={styles.label}>ชื่อสถานที่ *</Text>
        <TextInput
          style={styles.input}
          placeholder="เช่น วัดพระแก้ว"
          value={name}
          onChangeText={handleNameChange}
        />

        {/* ที่ตั้ง */}
        <Text style={styles.label}>ที่ตั้ง / จังหวัด *</Text>
        <TextInput
          style={styles.input}
          placeholder="เช่น กรุงเทพมหานคร"
          value={location}
          onChangeText={handleLocationChange}
        />

        {/* หมวดหมู่ (กดเพื่อเลือก) */}
        <Text style={styles.label}>หมวดหมู่ *</Text>
        <TouchableOpacity
          style={styles.selectInput}
          onPress={() => setCategoryModalVisible(true)}
          disabled={loading}
        >
          <Text style={category ? styles.selectText : styles.selectPlaceholder}>
            {category || "กดเพื่อเลือกหมวดหมู่"}
          </Text>
          <Text style={styles.selectArrow}>▼</Text>
        </TouchableOpacity>

        {/* คำอธิบายสถานที่ (บันทึกลงคอลัมน์ explain สูงสุด 1,000 ตัวอักษร) */}
        <View style={styles.labelRow}>
          <Text style={styles.label}>คำอธิบายสถานที่</Text>
          <Text style={styles.charCounter}>{explain.length} / 1000</Text>
        </View>
        <TextInput
          style={styles.explainInput}
          placeholder="เล่าจุดเด่น บรรยากาศ ประวัติ หรือสิ่งที่น่าสนใจของสถานที่นี้ (พิมพ์ได้สูงสุด 1,000 ตัวอักษร)..."
          placeholderTextColor="#9CA3AF"
          value={explain}
          onChangeText={setExplain}
          multiline
          textAlignVertical="top"
          maxLength={1000}
        />

        {/* Modal รายการหมวดหมู่ */}
        <Modal
          visible={categoryModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setCategoryModalVisible(false)}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setCategoryModalVisible(false)}
          >
            <View style={styles.modalBox}>
              <Text style={styles.modalHeader}>เลือกหมวดหมู่สถานที่</Text>

              {CATEGORIES.map((item) => {
                const isSelected = category === item;
                return (
                  <TouchableOpacity
                    key={item}
                    style={[
                      styles.modalOption,
                      isSelected && styles.modalOptionSelected,
                    ]}
                    onPress={() => {
                      setCategory(item);
                      setCategoryModalVisible(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        isSelected && styles.modalOptionTextSelected,
                      ]}
                    >
                      {item}
                    </Text>
                    {isSelected && <Text style={styles.checkMark}>✓</Text>}
                  </TouchableOpacity>
                );
              })}

              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => setCategoryModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>ยกเลิก</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </Modal>

        {/* เวลาเปิดปิด (ตัวเลือกภาษาไทย แต่เก็บค่าเป็น AM/PM) */}
        <Text style={styles.label}>เวลาเปิด-ปิด</Text>
        <TouchableOpacity
          style={styles.selectInput}
          onPress={() => setScheduleModalVisible(true)}
          disabled={loading}
        >
          <Text
            style={[
              styles.selectText,
              { flex: 1, paddingRight: 8 },
              !dateTimeDisplay && styles.selectPlaceholder,
            ]}
          >
            {dateTimeDisplay ||
              "กดเพื่อเลือกวันและเวลาเปิด-ปิด (เช่น 08:00 น. - 18:00 น.)"}
          </Text>
          <Text style={styles.selectArrow}>🕒</Text>
        </TouchableOpacity>

        {/* Modal ตั้งค่าวันและเวลาเปิด-ปิด */}
        <Modal
          visible={scheduleModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setScheduleModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.modalBox, { maxHeight: "88%" }]}>
              <Text style={styles.modalHeader}>ตั้งค่าวันและเวลาเปิด-ปิด</Text>

              {firstOpenDay && (
                <TouchableOpacity
                  style={styles.applyAllButton}
                  onPress={() =>
                    applyTimeToAllOpenDays(
                      weekSchedule[firstOpenDay.key].openTime,
                      weekSchedule[firstOpenDay.key].closeTime,
                    )
                  }
                >
                  <Text style={styles.applyAllButtonText}>
                    ใช้เวลา{" "}
                    {getThaiTimeLabel(weekSchedule[firstOpenDay.key].openTime)}{" "}
                    -{" "}
                    {getThaiTimeLabel(weekSchedule[firstOpenDay.key].closeTime)}{" "}
                    กับทุกวันที่เปิด
                  </Text>
                </TouchableOpacity>
              )}

              <ScrollView style={{ marginVertical: 6 }}>
                {DAYS_OF_WEEK.map((day) => {
                  const item = weekSchedule[day.key];
                  return (
                    <View key={day.key} style={styles.dayRow}>
                      <TouchableOpacity
                        style={[
                          styles.dayToggle,
                          item.isOpen
                            ? styles.dayToggleOpen
                            : styles.dayToggleClosed,
                        ]}
                        onPress={() => toggleDayOpen(day.key)}
                      >
                        <Text
                          style={[
                            styles.dayKeyText,
                            !item.isOpen && styles.dayClosedText,
                          ]}
                        >
                          วัน{day.thai}
                        </Text>
                        <Text
                          style={[
                            styles.dayStatusBadge,
                            item.isOpen ? styles.badgeOpen : styles.badgeClosed,
                          ]}
                        >
                          {item.isOpen ? "เปิด" : "ปิด"}
                        </Text>
                      </TouchableOpacity>

                      {item.isOpen ? (
                        <View style={styles.timeRangeRow}>
                          <TouchableOpacity
                            style={styles.timePill}
                            onPress={() =>
                              setTimePickerTarget({
                                dayKey: day.key,
                                field: "openTime",
                              })
                            }
                          >
                            <Text style={styles.timePillText}>
                              {getThaiTimeLabel(item.openTime)}
                            </Text>
                          </TouchableOpacity>

                          <Text style={styles.timeDash}>-</Text>

                          <TouchableOpacity
                            style={styles.timePill}
                            onPress={() =>
                              setTimePickerTarget({
                                dayKey: day.key,
                                field: "closeTime",
                              })
                            }
                          >
                            <Text style={styles.timePillText}>
                              {getThaiTimeLabel(item.closeTime)}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <Text style={styles.closedLabelText}>หยุดทำการ</Text>
                      )}
                    </View>
                  );
                })}
              </ScrollView>

              <View style={styles.schedulePreviewBox}>
                <Text style={styles.schedulePreviewLabel}>
                  สรุปเวลา (ภาษาไทย):
                </Text>
                <Text style={styles.schedulePreviewThai}>
                  {formatWeekScheduleThai(weekSchedule)}
                </Text>
                <Text style={styles.schedulePreviewDb}>
                  ค่าที่บันทึกลงระบบ: {formatWeekSchedule(weekSchedule)}
                </Text>
              </View>

              <View style={styles.modalActionRow}>
                <TouchableOpacity
                  style={styles.modalSecondaryBtn}
                  onPress={() => setScheduleModalVisible(false)}
                >
                  <Text style={styles.modalCancelText}>ยกเลิก</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.modalPrimaryBtn}
                  onPress={confirmSchedule}
                >
                  <Text style={styles.modalPrimaryBtnText}>ยืนยันเวลา</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Modal ย่อยสำหรับเลือกเวลา (แสดงตัวเลือกภาษาไทย เช่น 08:00 น.) */}
        <Modal
          visible={timePickerTarget !== null}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setTimePickerTarget(null)}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setTimePickerTarget(null)}
          >
            <View style={[styles.modalBox, { maxHeight: "70%" }]}>
              <Text style={styles.modalHeader}>
                เลือก
                {timePickerTarget?.field === "openTime"
                  ? "เวลาเปิด"
                  : "เวลาปิด"}{" "}
                (วัน{selectedDayThai})
              </Text>

              <ScrollView>
                <View style={styles.timeGrid}>
                  {TIME_OPTIONS.map((t) => {
                    const currentVal = timePickerTarget
                      ? weekSchedule[timePickerTarget.dayKey][
                          timePickerTarget.field
                        ]
                      : "";
                    const isSelected = currentVal === t.value;
                    return (
                      <TouchableOpacity
                        key={t.value}
                        style={[
                          styles.timeGridItem,
                          isSelected && styles.timeGridItemSelected,
                        ]}
                        onPress={() => selectTimeValue(t.value)}
                      >
                        <Text
                          style={[
                            styles.timeGridText,
                            isSelected && styles.timeGridTextSelected,
                          ]}
                        >
                          {t.thaiLabel}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>

              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => setTimePickerTarget(null)}
              >
                <Text style={styles.modalCancelText}>ปิด</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </Modal>

        {/* อัพโหลดรูปภาพ (กดเพื่อเลือก กล้อง หรือ แกลเลอรี่) */}
        <Text style={styles.label}>รูปภาพสถานที่ *</Text>
        <TouchableOpacity
          style={styles.cameraButton}
          onPress={() => setImageModalVisible(true)}
          disabled={imageLoading || loading}
        >
          {imageLoading ? (
            <ActivityIndicator color="#2563EB" />
          ) : (
            <Text style={styles.cameraButtonText}>🖼️ อัพโหลดรูปภาพ</Text>
          )}
        </TouchableOpacity>

        {/* Modal เลือกวิธีอัพโหลดรูปภาพ */}
        <Modal
          visible={imageModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setImageModalVisible(false)}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setImageModalVisible(false)}
          >
            <View style={styles.modalBox}>
              <Text style={styles.modalHeader}>เลือกวิธีอัพโหลดรูปภาพ</Text>

              <TouchableOpacity
                style={styles.imageChoiceButton}
                onPress={takePhoto}
              >
                <Text style={styles.imageChoiceTitle}>📷 เปิดกล้องถ่ายรูป</Text>
                <Text style={styles.imageChoiceDesc}>
                  ถ่ายภาพสถานที่ใหม่จากกล้องมือถือทันที
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.imageChoiceButton}
                onPress={pickImageFromGallery}
              >
                <Text style={styles.imageChoiceTitle}>
                  🖼️ เปิดแกลเลอรี่รูปภาพ
                </Text>
                <Text style={styles.imageChoiceDesc}>
                  เลือกรูปภาพสถานที่ที่มีอยู่ในเครื่องของคุณ
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => setImageModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>ยกเลิก</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </Modal>

        {image && (
          <View style={styles.previewContainer}>
            <Image source={{ uri: image }} style={styles.preview} />

            <TouchableOpacity
              onPress={() => {
                setImage(null);
                setImageBase64(null);
              }}
              disabled={loading}
              style={styles.removeButton}
            >
              <Text style={styles.removeButtonText}>
                ลบรูปภาพ / อัพโหลดใหม่
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* เบอร์โทรศัพท์ (00-000-0000 หรือ 000-000-0000) */}
        <Text style={styles.label}>เบอร์โทรศัพท์</Text>
        <TextInput
          style={styles.input}
          placeholder="เช่น 02-123-4567 หรือ 081-234-5678"
          value={phoneNumber}
          onChangeText={handlePhoneChange}
          keyboardType="phone-pad"
          maxLength={12}
        />

        {/* GPS (กดเพื่อเปิดตัวเลือก 2 แบบ) */}
        <Text style={styles.label}>ตำแหน่งสถานที่ *</Text>
        <TouchableOpacity
          style={styles.gpsButton}
          onPress={() => setLocationModalVisible(true)}
          disabled={locationLoading || loading}
        >
          {locationLoading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.gpsButtonText}>📍 ใช้ตำแหน่ง GPS</Text>
          )}
        </TouchableOpacity>

        {/* Modal เลือกรูปแบบตำแหน่ง GPS */}
        <Modal
          visible={locationModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setLocationModalVisible(false)}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setLocationModalVisible(false)}
          >
            <View style={styles.modalBox}>
              <Text style={styles.modalHeader}>
                เลือกวิธีระบุตำแหน่งสถานที่
              </Text>

              <TouchableOpacity
                style={styles.locationChoiceButton}
                onPress={getCurrentLocation}
              >
                <Text style={styles.locationChoiceTitle}>
                  📱 ใช้ตำแหน่ง GPS ปัจจุบันของมือถือ
                </Text>
                <Text style={styles.locationChoiceDesc}>
                  ดึงพิกัดจากตำแหน่งที่เครื่องของคุณอยู่ตอนนี้
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.locationChoiceButton}
                onPress={getLocationFromPlaceName}
              >
                <Text style={styles.locationChoiceTitle}>
                  🔍 ใช้ตำแหน่งตามชื่อสถานที่และที่ตั้ง/จังหวัด
                </Text>
                <Text style={styles.locationChoiceDesc}>
                  {name.trim() || location.trim()
                    ? `ค้นหาพิกัดของ "${[name.trim(), location.trim()].filter(Boolean).join(" ")}"`
                    : "กรุณากรอกชื่อสถานที่หรือที่ตั้ง/จังหวัดด้านบนก่อนเลือก"}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => setLocationModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>ยกเลิก</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </Modal>

        {latitude !== null && longitude !== null && (
          <View style={styles.gpsInfo}>
            <Text style={styles.gpsSuccess}>✓ ตรวจจับตำแหน่งสำเร็จ</Text>
            {locationSource ? (
              <Text style={styles.gpsSourceText}>ที่มา: {locationSource}</Text>
            ) : null}
            <Text style={styles.gpsText}>Latitude: {latitude}</Text>
            <Text style={styles.gpsText}>Longitude: {longitude}</Text>
          </View>
        )}

        {/* ปุ่มบันทึก */}
        <TouchableOpacity
          style={[styles.button, loading && styles.disabledButton]}
          onPress={submitPlace}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>ส่งข้อมูลสถานที่</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// =========================
// Styles
// =========================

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
    alignItems: "center",
    marginBottom: 8,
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
    marginLeft: 8,
  },
  backButtonText: {
    color: "#2563EB",
    fontSize: 14,
    fontWeight: "bold",
  },
  subtitle: {
    fontSize: 14,
    color: "#666",
    marginBottom: 25,
  },
  label: {
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 8,
    marginTop: 15,
    color: "#333",
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  charCounter: {
    fontSize: 12,
    color: "#6B7280",
    marginBottom: 8,
  },
  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 10,
    padding: 13,
    fontSize: 15,
  },
  explainInput: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 10,
    padding: 13,
    fontSize: 15,
    minHeight: 130,
    lineHeight: 22,
  },
  selectInput: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 10,
    padding: 13,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  selectText: {
    fontSize: 15,
    color: "#111827",
  },
  selectPlaceholder: {
    fontSize: 15,
    color: "#9CA3AF",
  },
  selectArrow: {
    fontSize: 14,
    color: "#6B7280",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "center",
    padding: 20,
  },
  modalBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 16,
  },
  modalHeader: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#1F2937",
    marginBottom: 12,
    textAlign: "center",
  },
  modalOption: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 10,
    marginBottom: 6,
    backgroundColor: "#F9FAFB",
  },
  modalOptionSelected: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#2563EB",
  },
  modalOptionText: {
    fontSize: 16,
    color: "#374151",
  },
  modalOptionTextSelected: {
    color: "#2563EB",
    fontWeight: "bold",
  },
  checkMark: {
    fontSize: 16,
    color: "#2563EB",
    fontWeight: "bold",
  },
  applyAllButton: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 8,
    alignItems: "center",
  },
  applyAllButtonText: {
    color: "#2563EB",
    fontSize: 12,
    fontWeight: "600",
  },
  dayRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  dayToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    width: 132,
  },
  dayToggleOpen: {
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#86EFAC",
  },
  dayToggleClosed: {
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  dayKeyText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#1F2937",
  },
  dayClosedText: {
    color: "#991B1B",
  },
  dayStatusBadge: {
    fontSize: 11,
    fontWeight: "bold",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: "hidden",
  },
  badgeOpen: {
    backgroundColor: "#16A34A",
    color: "#FFFFFF",
  },
  badgeClosed: {
    backgroundColor: "#DC2626",
    color: "#FFFFFF",
  },
  timeRangeRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  timePill: {
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    minWidth: 74,
    alignItems: "center",
  },
  timePillText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
  },
  timeDash: {
    marginHorizontal: 5,
    color: "#6B7280",
    fontWeight: "bold",
  },
  closedLabelText: {
    fontSize: 13,
    color: "#9CA3AF",
    fontStyle: "italic",
    paddingRight: 16,
  },
  schedulePreviewBox: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
  },
  schedulePreviewLabel: {
    fontSize: 12,
    color: "#64748B",
    marginBottom: 2,
  },
  schedulePreviewThai: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#1E293B",
    marginBottom: 4,
  },
  schedulePreviewDb: {
    fontSize: 11,
    color: "#64748B",
  },
  modalActionRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 12,
  },
  modalSecondaryBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: "#F3F4F6",
  },
  modalPrimaryBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
    backgroundColor: "#2563EB",
  },
  modalPrimaryBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "bold",
  },
  timeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
  },
  timeGridItem: {
    width: "30%",
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    alignItems: "center",
  },
  timeGridItemSelected: {
    backgroundColor: "#2563EB",
    borderColor: "#2563EB",
  },
  timeGridText: {
    fontSize: 13,
    color: "#374151",
    fontWeight: "600",
  },
  timeGridTextSelected: {
    color: "#FFFFFF",
  },
  imageChoiceButton: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#93C5FD",
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
  },
  imageChoiceTitle: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#1D4ED8",
    marginBottom: 4,
  },
  imageChoiceDesc: {
    fontSize: 13,
    color: "#4B5563",
  },
  locationChoiceButton: {
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#86EFAC",
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
  },
  locationChoiceTitle: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#15803D",
    marginBottom: 4,
  },
  locationChoiceDesc: {
    fontSize: 13,
    color: "#4B5563",
  },
  modalCancelButton: {
    marginTop: 8,
    paddingVertical: 12,
    alignItems: "center",
  },
  modalCancelText: {
    fontSize: 15,
    color: "#6B7280",
    fontWeight: "600",
  },
  cameraButton: {
    backgroundColor: "#E0E7FF",
    padding: 16,
    borderRadius: 10,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#2563EB",
    borderStyle: "dashed",
  },
  cameraButtonText: {
    color: "#2563EB",
    fontSize: 16,
    fontWeight: "bold",
  },
  previewContainer: {
    marginTop: 15,
    alignItems: "center",
  },
  preview: {
    width: "100%",
    height: 220,
    borderRadius: 10,
  },
  removeButton: {
    marginTop: 10,
    padding: 10,
  },
  removeButtonText: {
    color: "#DC2626",
    fontWeight: "bold",
  },
  gpsButton: {
    backgroundColor: "#16A34A",
    padding: 16,
    borderRadius: 10,
    alignItems: "center",
  },
  gpsButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "bold",
  },
  gpsInfo: {
    backgroundColor: "#DCFCE7",
    padding: 15,
    borderRadius: 10,
    marginTop: 12,
  },
  gpsSuccess: {
    color: "#15803D",
    fontWeight: "bold",
    marginBottom: 4,
  },
  gpsSourceText: {
    color: "#166534",
    fontSize: 13,
    marginBottom: 6,
  },
  gpsText: {
    color: "#333",
    fontSize: 14,
    marginTop: 4,
  },
  button: {
    backgroundColor: "#2563EB",
    padding: 16,
    borderRadius: 10,
    alignItems: "center",
    marginTop: 25,
  },
  disabledButton: {
    opacity: 0.6,
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "bold",
  },
});
