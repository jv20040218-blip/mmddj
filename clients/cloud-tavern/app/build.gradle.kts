plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.yuntavern.client"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.yuntavern.client"
        minSdk = 26
        targetSdk = 34
        versionCode = 12
        versionName = "0.9.0"
        testInstrumentationRunner = "com.yuntavern.client.ZoomTestRunner"
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}
