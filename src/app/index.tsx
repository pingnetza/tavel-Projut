import { Link, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import {
  BackHandler,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

export default function HomeScreen() {
  // เมื่ออยู่ที่หน้าหลักนี้ ถ้าผู้ใช้กดปุ่มย้อนกลับของ Android ให้ปิดแอปทันที
  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        BackHandler.exitApp();
        return true;
      };

      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        onBackPress,
      );

      return () => subscription.remove();
    }, []),
  );

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Travel Review</Text>

      <Image
        source={require("../../assets/images/home.jpeg")}
        style={styles.heroImage}
        resizeMode="cover"
      />

      <Text style={styles.subtitle}>ค้นพบสถานที่ท่องเที่ยวที่น่าสนใจ</Text>

      <Link href="/places" asChild>
        <Pressable style={styles.button}>
          <Text style={styles.buttonText}>สถานที่ท่องเที่ยว</Text>
        </Pressable>
      </Link>

      <Link href="/ai-planner" asChild>
        <Pressable style={styles.aiButton}>
          <Text style={styles.buttonText}>✨ AI จัดทริปท่องเที่ยว</Text>
        </Pressable>
      </Link>

      <Link href="/add-place" asChild>
        <Pressable style={styles.button}>
          <Text style={styles.buttonText}>เพิ่มสถานที่ท่องเที่ยว</Text>
        </Pressable>
      </Link>

      <Link href="/review" asChild>
        <Pressable style={styles.button}>
          <Text style={styles.buttonText}>หน้ารีวิว</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F5F7FA",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  heroImage: {
    width: "100%",
    height: 180,
    borderRadius: 16,
    marginBottom: 16,
  },

  title: {
    fontSize: 32,
    fontWeight: "bold",
    color: "#2563EB",
    marginBottom: 10,
  },

  subtitle: {
    fontSize: 16,
    color: "#666",
    marginBottom: 30,
  },

  button: {
    backgroundColor: "#2563EB",
    width: "100%",
    padding: 16,
    borderRadius: 12,
    alignItems: "center",
    marginBottom: 14,
  },

  aiButton: {
    backgroundColor: "#1D4ED8",
    width: "100%",
    padding: 16,
    borderRadius: 12,
    alignItems: "center",
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: "#93C5FD",
  },

  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "bold",
  },
});
